import { Decimal, roundDownToStep, ZERO } from "./decimal.ts";
import type { AccountSnapshot, OrderSide } from "./exchange.ts";
import type { Instrument } from "./market.ts";

export interface PlannedTrade {
	instrumentId: string;
	side: OrderSide;
	quantity: Decimal;
	reduceOnly: boolean;
	/** True when a complete fill leaves the position within one lot of its target. */
	reachesTarget: boolean;
}

export interface TradePlan {
	trades: Array<PlannedTrade>;
	/** Instruments whose position is already within one lot of the target. */
	onTarget: ReadonlySet<string>;
}

export interface PlanInput {
	targets: ReadonlyMap<string, number>;
	snapshot: AccountSnapshot;
	instruments: ReadonlyMap<string, Instrument>;
	/** Mid price by instrument id. Without a price, an instrument can only be closed in full. */
	prices: ReadonlyMap<string, Decimal>;
	/** Instruments that get no trade, whatever their target or position. */
	frozen: ReadonlySet<string>;
	/** Fraction of equity kept out of sizing, to pay fees and slippage. */
	cashBuffer: Decimal;
	/** Changes smaller than this fraction of equity are skipped, except full closes. */
	minTradeWeight: Decimal;
	/**
	 * Largest gap between position and target that is left alone, as a fraction of the target.
	 * Pending changes and full closes ignore it.
	 */
	driftBand: Decimal;
	/** Instruments with a change that has not been traded completely yet. */
	pending: ReadonlySet<string>;
}

/**
 * Plans the trades that move actual positions to the target portfolio.
 * Reducing trades come first. A reversal becomes a full close plus a separate opening trade.
 */
export function planTrades(input: PlanInput): TradePlan {
	const { targets, snapshot, instruments, prices, frozen } = input;
	const sizingEquity = Decimal.max(ZERO, snapshot.equity).times(
		new Decimal(1).minus(input.cashBuffer),
	);
	const minTradeValue = Decimal.max(ZERO, snapshot.equity).times(input.minTradeWeight);
	const reducing: Array<PlannedTrade> = [];
	const opening: Array<PlannedTrade> = [];
	const onTarget = new Set<string>();

	const instrumentIds = [...new Set([...targets.keys(), ...snapshot.positions.keys()])]
		.filter((id) => !frozen.has(id))
		.toSorted();
	for (const instrumentId of instrumentIds) {
		const instrument = instruments.get(instrumentId);
		if (!instrument) {
			throw new Error(`Missing instrument for ${instrumentId}`);
		}
		const price = prices.get(instrumentId);
		const weight = targets.get(instrumentId) ?? 0;
		if (!price && weight !== 0) {
			continue;
		}
		const position = snapshot.positions.get(instrumentId) ?? ZERO;
		const target = price ? sizingEquity.times(weight).div(price) : ZERO;
		const gap = target.minus(position).abs();
		if (gap.lt(instrument.lotSize)) {
			onTarget.add(instrumentId);
			continue;
		}
		const crossesZero = position.times(target).lt(0);

		const add = (
			list: Array<PlannedTrade>,
			delta: Decimal,
			reduceOnly: boolean,
			isClose: boolean,
		) => {
			const quantity = roundDownToStep(delta.abs(), instrument.lotSize);
			const value = price?.times(quantity);
			if (quantity.isZero() || value?.lt(instrument.minNotional)) {
				return;
			}
			if (!isClose && value?.lt(minTradeValue)) {
				return;
			}
			list.push({
				instrumentId,
				side: delta.gt(0) ? "buy" : "sell",
				quantity,
				reduceOnly,
				reachesTarget: !crossesZero,
			});
		};

		if (target.isZero() || crossesZero) {
			add(reducing, position.neg(), true, true);
			add(opening, target, false, false);
		} else if (!input.pending.has(instrumentId) && gap.lte(target.abs().times(input.driftBand))) {
			continue;
		} else if (target.abs().lt(position.abs())) {
			add(reducing, target.minus(position), true, false);
		} else {
			add(opening, target.minus(position), false, false);
		}
	}
	return { trades: [...reducing, ...opening], onTarget };
}

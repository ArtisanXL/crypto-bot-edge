import { Decimal, roundDownToStep, ZERO } from "./decimal.ts";
import type { AccountSnapshot, OrderSide } from "./exchange.ts";
import type { Instrument } from "./market.ts";

export interface PlannedTrade {
	instrumentId: string;
	side: OrderSide;
	quantity: Decimal;
	reduceOnly: boolean;
}

export interface PlanInput {
	targets: ReadonlyMap<string, number>;
	snapshot: AccountSnapshot;
	instruments: ReadonlyMap<string, Instrument>;
	/** Mid price by instrument id. */
	prices: ReadonlyMap<string, Decimal>;
	/** Fraction of equity kept out of sizing, to pay fees and slippage. */
	cashBuffer: Decimal;
	/** Changes smaller than this fraction of equity are skipped, except full closes. */
	minTradeWeight: Decimal;
}

function requireEntry<T>(map: ReadonlyMap<string, T>, id: string, what: string): T {
	const value = map.get(id);
	if (value === undefined) {
		throw new Error(`Missing ${what} for ${id}`);
	}
	return value;
}

/**
 * Plans the trades that move actual positions to the target portfolio.
 * Reducing trades come first. A reversal becomes a full close plus a separate opening trade.
 */
export function planTrades(input: PlanInput): Array<PlannedTrade> {
	const { targets, snapshot, instruments, prices } = input;
	const sizingEquity = Decimal.max(ZERO, snapshot.equity).times(
		new Decimal(1).minus(input.cashBuffer),
	);
	const minTradeValue = Decimal.max(ZERO, snapshot.equity).times(input.minTradeWeight);
	const reducing: Array<PlannedTrade> = [];
	const opening: Array<PlannedTrade> = [];

	const instrumentIds = [...new Set([...targets.keys(), ...snapshot.positions.keys()])].toSorted();
	for (const instrumentId of instrumentIds) {
		const instrument = requireEntry(instruments, instrumentId, "instrument");
		const price = requireEntry(prices, instrumentId, "price");
		const position = snapshot.positions.get(instrumentId) ?? ZERO;
		const target = sizingEquity.times(targets.get(instrumentId) ?? 0).div(price);

		const add = (
			list: Array<PlannedTrade>,
			delta: Decimal,
			reduceOnly: boolean,
			isClose: boolean,
		) => {
			const quantity = roundDownToStep(delta.abs(), instrument.lotSize);
			const value = quantity.times(price);
			if (quantity.isZero() || value.lt(instrument.minNotional)) {
				return;
			}
			if (!isClose && value.lt(minTradeValue)) {
				return;
			}
			list.push({ instrumentId, side: delta.gt(0) ? "buy" : "sell", quantity, reduceOnly });
		};

		const crossesZero = position.times(target).lt(0);
		if (target.isZero() || crossesZero) {
			add(reducing, position.neg(), true, true);
			add(opening, target, false, false);
		} else if (target.abs().lt(position.abs())) {
			add(reducing, target.minus(position), true, false);
		} else {
			add(opening, target.minus(position), false, false);
		}
	}
	return [...reducing, ...opening];
}

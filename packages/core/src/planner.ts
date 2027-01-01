import { Decimal, roundDownToStep, ZERO } from "./decimal.ts";
import type { AccountSnapshot, OrderSide } from "./exchange.ts";
import type { Instrument, Quote } from "./market.ts";
import { expectedFillPrice, isWithinMaxSpread } from "./market.ts";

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
	/** Instruments with a zero target whose position is too small for a sell order. */
	dust: ReadonlySet<string>;
	/**
	 * Instruments that get no trade because it would be below the exchange minimum. Buys that fall
	 * below it only because cash is short are left out.
	 */
	belowMinimum: ReadonlySet<string>;
}

export interface PlanInput {
	targets: ReadonlyMap<string, number>;
	snapshot: AccountSnapshot;
	instruments: ReadonlyMap<string, Instrument>;
	/** Mid price by instrument id. Without a price, an instrument can only be closed in full. */
	prices: ReadonlyMap<string, Decimal>;
	/** Valid quotes by instrument id. An instrument without one gets no opening trade. */
	quotes: ReadonlyMap<string, Quote>;
	/**
	 * Largest spread of a quote that backs an opening trade, as a fraction of the mid price. Left
	 * out means no limit.
	 */
	maxSpread?: Decimal | undefined;
	/** Instruments that can trade right now. Only their sales count as available cash. */
	executable: ReadonlySet<string>;
	/** Expected fee, as a fraction of traded value. */
	feeRate: Decimal;
	/** Expected price movement against a trade, as a fraction, on top of the spread. */
	slippageRate: Decimal;
	/** Instruments that get no trade, whatever their target or position. */
	frozen: ReadonlySet<string>;
	/** Fraction of equity kept out of sizing and out of available cash, to pay fees and slippage. */
	cashBuffer: Decimal;
	/**
	 * Changes smaller than this fraction of equity are skipped, except full closes. It applies before
	 * buys are scaled down to the available cash.
	 */
	minTradeWeight: Decimal;
	/**
	 * Largest gap between position and target that is left alone, as a fraction of the target.
	 * Pending changes and full closes ignore it.
	 */
	driftBand: Decimal;
	/** Instruments with a change that has not been traded completely yet. */
	pending: ReadonlySet<string>;
}

/** What decides whether the exchange accepts the size of a trade. */
type MinimumInput = Pick<PlanInput, "instruments" | "quotes" | "prices" | "slippageRate">;

function getInstrument(
	{ instruments }: Pick<PlanInput, "instruments">,
	instrumentId: string,
): Instrument {
	const instrument = instruments.get(instrumentId);
	if (!instrument) {
		throw new Error(`Missing instrument for ${instrumentId}`);
	}
	return instrument;
}

/**
 * Whether the exchange would refuse a trade of this size. A buy is valued at the mid price, and a
 * sale at its expected fill price while there is a quote. Without any price, only the lot and the
 * minimum quantity count.
 */
function isBelowMinimum(
	trade: Pick<PlannedTrade, "instrumentId" | "side" | "quantity">,
	input: MinimumInput,
): boolean {
	const { instrumentId, side, quantity } = trade;
	const { lotSize, minNotional, minQuantity = ZERO, tickSize } = getInstrument(input, instrumentId);
	const quote = input.quotes.get(instrumentId);
	const price =
		side === "sell" && quote
			? expectedFillPrice(quote, side, input.slippageRate, tickSize)
			: input.prices.get(instrumentId);
	return (
		quantity.lt(lotSize) ||
		quantity.lt(minQuantity) ||
		(price?.times(quantity).lt(minNotional) ?? false)
	);
}

/** The order that closes a position, as far as its lot size allows. */
function closingTrade(
	instrumentId: string,
	position: Decimal,
	input: MinimumInput,
): Pick<PlannedTrade, "instrumentId" | "side" | "quantity"> {
	return {
		instrumentId,
		side: position.gt(0) ? "sell" : "buy",
		quantity: roundDownToStep(position.abs(), getInstrument(input, instrumentId).lotSize),
	};
}

/** Whether the exchange would refuse the order that closes this position, because it is too small. */
export function isDust(instrumentId: string, position: Decimal, input: MinimumInput): boolean {
	return isBelowMinimum(closingTrade(instrumentId, position, input), input);
}

/** Cash gained by a trade after its fee, negative for a buy. Zero without a quote. */
function expectedCashFlow(trade: PlannedTrade, input: PlanInput): Decimal {
	const { instrumentId, side, quantity } = trade;
	const quote = input.quotes.get(instrumentId);
	if (!quote) {
		return ZERO;
	}
	const { tickSize } = getInstrument(input, instrumentId);
	const value = expectedFillPrice(quote, side, input.slippageRate, tickSize).times(quantity);
	return side === "buy"
		? value.times(input.feeRate.plus(1)).neg()
		: value.times(new Decimal(1).minus(input.feeRate));
}

/**
 * Shrinks opening buys by one factor until they fit into the available cash: cash plus the net
 * proceeds of executable sales, less the cash buffer. Their own costs may use the buffer. When a
 * buy would fall below the exchange minimum, the smallest such buy is dropped, ties by instrument
 * id, and the others are scaled again from their planned size.
 */
function fitBuysToCash(
	reducing: ReadonlyArray<PlannedTrade>,
	opening: ReadonlyArray<PlannedTrade>,
	input: PlanInput,
): Array<PlannedTrade> {
	const { snapshot, prices } = input;
	const valueOf = ({ instrumentId, quantity }: PlannedTrade) =>
		quantity.times(prices.get(instrumentId) ?? 0);
	const cashAfterSales = reducing
		.filter((trade) => trade.side === "sell" && input.executable.has(trade.instrumentId))
		.reduce((sum, trade) => sum.plus(expectedCashFlow(trade, input)), snapshot.cash);
	const availableCash = cashAfterSales.minus(
		Decimal.max(ZERO, snapshot.equity).times(input.cashBuffer),
	);

	const fit = (buys: ReadonlyArray<PlannedTrade>): ReadonlyArray<PlannedTrade> => {
		const value = buys.reduce((sum, trade) => sum.plus(valueOf(trade)), ZERO);
		const cost = buys.reduce((sum, trade) => sum.minus(expectedCashFlow(trade, input)), ZERO);
		if (value.lte(availableCash) && cost.lte(cashAfterSales)) {
			return buys;
		}
		const factor = Decimal.max(
			ZERO,
			Decimal.min(availableCash.div(value), cashAfterSales.div(cost)),
		);
		const scale = (trade: PlannedTrade): PlannedTrade => ({
			...trade,
			quantity: roundDownToStep(
				trade.quantity.times(factor),
				getInstrument(input, trade.instrumentId).lotSize,
			),
			reachesTarget: false,
		});
		const [smallest] = buys
			.filter((trade) => isBelowMinimum(scale(trade), input))
			.toSorted((a, b) => valueOf(a).cmp(valueOf(b)) || (a.instrumentId < b.instrumentId ? -1 : 1));
		return smallest ? fit(buys.filter((buy) => buy !== smallest)) : buys.map(scale);
	};
	const fitted = new Map(
		fit(opening.filter((trade) => trade.side === "buy")).map((trade) => [
			trade.instrumentId,
			trade,
		]),
	);
	return opening.flatMap((trade) =>
		trade.side === "buy" ? (fitted.get(trade.instrumentId) ?? []) : trade,
	);
}

/**
 * Plans the trades that move actual positions to the target portfolio.
 * Reducing trades come first. A reversal becomes a full close plus a separate opening trade.
 * A reduction that would leave less than the exchange minimum closes the whole position instead.
 * Buys that exceed the available cash are scaled down together.
 */
export function planTrades(input: PlanInput): TradePlan {
	const { targets, snapshot, prices, frozen } = input;
	const sizingEquity = Decimal.max(ZERO, snapshot.equity).times(
		new Decimal(1).minus(input.cashBuffer),
	);
	const minTradeValue = Decimal.max(ZERO, snapshot.equity).times(input.minTradeWeight);
	const reducing: Array<PlannedTrade> = [];
	const opening: Array<PlannedTrade> = [];
	const onTarget = new Set<string>();
	const dust = new Set<string>();
	const belowMinimum = new Set<string>();

	const instrumentIds = [...new Set([...targets.keys(), ...snapshot.positions.keys()])]
		.filter((id) => !frozen.has(id))
		.toSorted();
	for (const instrumentId of instrumentIds) {
		const instrument = getInstrument(input, instrumentId);
		const price = prices.get(instrumentId);
		const weight = targets.get(instrumentId) ?? 0;
		if (!price && weight !== 0) {
			continue;
		}
		const position = snapshot.positions.get(instrumentId) ?? ZERO;
		const target = price ? sizingEquity.times(weight).div(price) : ZERO;
		const gap = target.minus(position).abs();
		const { quantity: closeQuantity, side: closeSide } = closingTrade(
			instrumentId,
			position,
			input,
		);
		const isTooSmallToClose = (quantity: Decimal) =>
			isBelowMinimum({ instrumentId, side: closeSide, quantity }, input);
		if (weight === 0 && !position.isZero() && isDust(instrumentId, position, input)) {
			dust.add(instrumentId);
		}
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
			const rounded = roundDownToStep(delta.abs(), instrument.lotSize);
			const side = delta.gt(0) ? "buy" : "sell";
			if (isBelowMinimum({ instrumentId, side, quantity: rounded }, input)) {
				belowMinimum.add(instrumentId);
				return;
			}
			const quote = input.quotes.get(instrumentId);
			if (!reduceOnly && !(quote && isWithinMaxSpread(quote, input.maxSpread))) {
				return;
			}
			const leavesTooLittle = reduceOnly && isTooSmallToClose(position.abs().minus(rounded));
			if (!isClose && !leavesTooLittle && price?.times(rounded).lt(minTradeValue)) {
				return;
			}
			list.push({
				instrumentId,
				side,
				quantity: leavesTooLittle ? closeQuantity : rounded,
				reduceOnly,
				reachesTarget: !crossesZero,
			});
		};

		if (target.isZero() || crossesZero) {
			add(reducing, position.neg(), true, true);
			if (crossesZero) {
				add(opening, target, false, false);
			}
		} else if (!input.pending.has(instrumentId) && gap.lte(target.abs().times(input.driftBand))) {
			continue;
		} else if (target.abs().lt(position.abs())) {
			add(reducing, target.minus(position), true, false);
		} else {
			add(opening, target.minus(position), false, false);
		}
	}
	return {
		trades: [...reducing, ...fitBuysToCash(reducing, opening, input)],
		onTarget,
		dust,
		belowMinimum,
	};
}

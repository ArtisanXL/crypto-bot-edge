import { Decimal, ZERO } from "./decimal.ts";
import type { AccountSnapshot, OrderSide } from "./exchange.ts";
import type { Instrument, Quote } from "./market.ts";
import { isFreshQuote, isWithinMaxSpread, midPrice } from "./market.ts";

export interface RiskLimits {
	/** Largest absolute position value per instrument, as a fraction of equity. */
	maxPositionWeight: Decimal;
	/** Largest sum of absolute position values, as a fraction of equity. */
	maxGrossExposure: Decimal;
	/** Largest fall in equity since the start of the UTC day, as a fraction. */
	maxDailyLoss: Decimal;
	/** Fall in equity from its peak that engages the kill switch, as a fraction. */
	maxDrawdown: Decimal;
	/** Oldest quote that may back an opening order, in milliseconds. */
	maxQuoteAgeMs: number;
	/**
	 * Largest sum of absolute position values without a fresh quote, as a fraction of equity.
	 * Above it, every opening order is refused.
	 */
	maxUnpricedWeight: Decimal;
	/**
	 * Largest spread of a quote that may back an opening order or value a position, as a fraction
	 * of the mid price. A quote above it counts as no fresh quote here. Left out means no limit.
	 */
	maxSpread?: Decimal | undefined;
}

export interface RiskContext {
	limits: RiskLimits;
	snapshot: AccountSnapshot;
	instruments: ReadonlyMap<string, Instrument>;
	/** The ordered instrument always needs a fresh quote here. */
	quotes: ReadonlyMap<string, Quote>;
	/** Last stored mid prices. They value other positions that have no fresh quote. */
	lastPrices: ReadonlyMap<string, Decimal>;
	now: number;
	killSwitchEngaged: boolean;
	dailyLossLimitHit: boolean;
	hasUnresolvedOrders: boolean;
}

export type RiskRejection =
	| "kill-switch"
	| "daily-loss-limit"
	| "unresolved-orders"
	| "stale-quote"
	| "no-equity"
	| "invalid-quantity"
	| "not-reducing"
	| "short-spot"
	| "max-position-weight"
	| "max-gross-exposure";

export type RiskVerdict =
	| { approved: true; reducing: boolean }
	| { approved: false; reason: RiskRejection; retryable: boolean };

const RETRYABLE: ReadonlySet<RiskRejection> = new Set(["unresolved-orders", "stale-quote"]);

function reject(reason: RiskRejection): RiskVerdict {
	return { approved: false, reason, retryable: RETRYABLE.has(reason) };
}

/** Whether a quote may back an opening order and value a position: fresh and not too wide. */
export function canSetPrice(
	quote: Quote | undefined,
	now: number,
	{ maxQuoteAgeMs, maxSpread }: Pick<RiskLimits, "maxQuoteAgeMs" | "maxSpread">,
): quote is Quote {
	return (
		quote !== undefined &&
		isFreshQuote(quote, now, maxQuoteAgeMs) &&
		isWithinMaxSpread(quote, maxSpread)
	);
}

/** Smallest share of the value of the holdings that needs a fresh quote in a good tick. */
const MIN_FRESH_HOLDINGS = 0.8;
/** The same for the instruments of the universe, while nothing is held. */
const MIN_FRESH_UNIVERSE = 0.5;

/**
 * Whether prices were fresh enough for a good tick: for 80% of the value of the holdings or, without
 * holdings, for half of the universe. With an empty universe too, no price is needed. A quote above
 * the maximum spread counts as not fresh.
 */
export function hasFreshPrices({
	limits,
	snapshot,
	universe,
	quotes,
	now,
}: Pick<RiskContext, "snapshot" | "quotes" | "now"> & {
	limits: Pick<RiskLimits, "maxQuoteAgeMs" | "maxSpread">;
	universe: ReadonlyArray<string>;
}): boolean {
	const isFresh = (id: string) => canSetPrice(quotes.get(id), now, limits);
	if (snapshot.positions.size === 0) {
		return universe.filter(isFresh).length >= universe.length * MIN_FRESH_UNIVERSE;
	}
	let total = ZERO;
	let fresh = ZERO;
	for (const [id, quantity] of snapshot.positions) {
		const price = snapshot.valuations.get(id)?.price;
		if (!price) {
			return false;
		}
		const value = quantity.times(price).abs();
		total = total.plus(value);
		fresh = isFresh(id) ? fresh.plus(value) : fresh;
	}
	return fresh.gte(total.times(MIN_FRESH_HOLDINGS));
}

/**
 * Checks one order against actual positions. Reducing orders always pass, so that
 * no limit can trap the account in a position. An order marked reduce-only that would
 * not reduce the actual position is refused.
 */
export function evaluateOrder(
	order: { instrumentId: string; side: OrderSide; quantity: Decimal; reduceOnly: boolean },
	context: RiskContext,
): RiskVerdict {
	const { limits, snapshot, quotes } = context;
	if (!order.quantity.isFinite() || order.quantity.lte(0)) {
		return reject("invalid-quantity");
	}
	const position = snapshot.positions.get(order.instrumentId) ?? ZERO;
	const delta = order.side === "buy" ? order.quantity : order.quantity.neg();
	if (position.times(delta).lt(0) && delta.abs().lte(position.abs())) {
		return { approved: true, reducing: true };
	}
	if (order.reduceOnly) {
		return reject("not-reducing");
	}

	if (context.killSwitchEngaged) {
		return reject("kill-switch");
	}
	if (context.dailyLossLimitHit) {
		return reject("daily-loss-limit");
	}
	if (context.hasUnresolvedOrders) {
		return reject("unresolved-orders");
	}
	if (snapshot.equity.lte(0)) {
		return reject("no-equity");
	}

	const projected = new Map(snapshot.positions).set(order.instrumentId, position.plus(delta));
	if (
		context.instruments.get(order.instrumentId)?.marketType !== "perpetual" &&
		position.plus(delta).lt(0)
	) {
		return reject("short-spot");
	}

	let gross = ZERO;
	let unpriced = ZERO;
	for (const [instrumentId, quantity] of projected) {
		const quote = quotes.get(instrumentId);
		const hasFreshQuote = canSetPrice(quote, context.now, limits);
		if (!hasFreshQuote && instrumentId === order.instrumentId) {
			return reject("stale-quote");
		}
		const price = hasFreshQuote ? midPrice(quote) : context.lastPrices.get(instrumentId);
		if (!price?.gt(0)) {
			return reject("stale-quote");
		}
		const value = quantity.abs().times(price);
		if (!hasFreshQuote) {
			unpriced = unpriced.plus(value);
		}
		if (
			instrumentId === order.instrumentId &&
			value.gt(snapshot.equity.times(limits.maxPositionWeight))
		) {
			return reject("max-position-weight");
		}
		gross = gross.plus(value);
	}
	if (unpriced.gt(snapshot.equity.times(limits.maxUnpricedWeight))) {
		return reject("stale-quote");
	}
	if (gross.gt(snapshot.equity.times(limits.maxGrossExposure))) {
		return reject("max-gross-exposure");
	}
	return { approved: true, reducing: false };
}

export interface RiskDay {
	/** UTC calendar day, `YYYY-MM-DD`. */
	day: string;
	startEquity: string;
	lastEquity: string;
	/** Stays true until the next UTC day, even if equity recovers. */
	lossLimitHit: boolean;
}

/** Records equity for a UTC day. A new day starts from the last equity seen before it. */
export function markRiskDay(
	previous: RiskDay | null,
	day: string,
	equity: Decimal,
	maxDailyLoss: Decimal,
): RiskDay {
	const current = previous?.day === day ? previous : null;
	const startEquity = new Decimal(
		current?.startEquity ?? previous?.lastEquity ?? equity.toString(),
	);
	const loss = startEquity.minus(equity);
	return {
		day,
		startEquity: startEquity.toString(),
		lastEquity: equity.toString(),
		lossLimitHit:
			(current?.lossLimitHit ?? false) ||
			equity.lte(0) ||
			loss.gte(startEquity.times(maxDailyLoss)),
	};
}

/** Equity is stored as decimal strings in the quote asset. */
export interface DrawdownState {
	peakEquity: string;
	/** The previous reading. */
	lastEquity: string;
	/** Whether every holding had a fresh quote in the previous reading. */
	lastFullyPriced: boolean;
	/** Stays true until the owner releases the kill switch. */
	limitHit: boolean;
	quotedPrices: QuotedPrices;
}

/**
 * Prices of the last two readings in which an instrument had a fresh quote, newest first, by
 * instrument id. Both are the same after its first one.
 */
export type QuotedPrices = Record<string, [newest: string, previous: string]>;

export interface EquityReading {
	equity: Decimal;
	/** Whether every holding had a fresh quote. */
	fullyPriced: boolean;
	quotedPrices: QuotedPrices;
}

/**
 * Takes one equity reading for the drawdown limit. A holding without a fresh quote has the more
 * favorable of its last two quoted prices, so that one bad quote is never counted twice.
 * `freshPrices` holds the mid price of every instrument with a fresh quote.
 */
export function readEquity(
	snapshot: AccountSnapshot,
	freshPrices: ReadonlyMap<string, Decimal>,
	previousPrices: QuotedPrices,
): EquityReading {
	const quotedPrices: QuotedPrices = Object.fromEntries(
		Object.entries(previousPrices).filter(
			([id]) => snapshot.positions.has(id) || freshPrices.has(id),
		),
	);
	for (const [id, midPriceNow] of freshPrices) {
		const valuation = snapshot.valuations.get(id);
		if (valuation?.hasQuote !== false) {
			const newest = (valuation?.price ?? midPriceNow).toString();
			quotedPrices[id] = [newest, previousPrices[id]?.[0] ?? newest];
		}
	}
	let { equity } = snapshot;
	let fullyPriced = true;
	for (const [id, quantity] of snapshot.positions) {
		const valuation = snapshot.valuations.get(id);
		if (valuation?.hasQuote && freshPrices.has(id)) {
			continue;
		}
		fullyPriced = false;
		const prices = previousPrices[id];
		if (valuation && prices) {
			const value = Decimal.max(quantity.times(prices[0]), quantity.times(prices[1]));
			equity = equity.minus(quantity.times(valuation.price)).plus(value);
		}
	}
	return { equity, fullyPriced, quotedPrices };
}

/**
 * Adds one equity reading. A single bad reading changes nothing: the peak rises to the lower of
 * the last two readings, and the limit is tested against the higher. The peak rises only when both
 * were fully priced. Without a previous state, the first fully priced reading above zero becomes
 * the peak, and any other reading returns null.
 */
export function markDrawdown(
	previous: DrawdownState | null,
	reading: EquityReading,
	maxDrawdown: Decimal,
): DrawdownState | null {
	const { equity, fullyPriced, quotedPrices } = reading;
	if (!previous) {
		return fullyPriced && equity.gt(0)
			? {
					peakEquity: equity.toString(),
					lastEquity: equity.toString(),
					lastFullyPriced: true,
					limitHit: false,
					quotedPrices,
				}
			: null;
	}
	const canRaisePeak = fullyPriced && previous.lastFullyPriced;
	const peak = canRaisePeak
		? Decimal.max(previous.peakEquity, Decimal.min(previous.lastEquity, equity))
		: new Decimal(previous.peakEquity);
	const threshold = peak.times(new Decimal(1).minus(maxDrawdown));
	return {
		peakEquity: peak.toString(),
		lastEquity: equity.toString(),
		lastFullyPriced: fullyPriced,
		limitHit: previous.limitHit || Decimal.max(previous.lastEquity, equity).lte(threshold),
		quotedPrices,
	};
}

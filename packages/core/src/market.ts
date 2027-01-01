import { Decimal, roundToWorseTick } from "./decimal.ts";
import type { OrderSide } from "./exchange.ts";
import type { CandleInterval } from "./time.ts";

export type MarketType = "spot" | "perpetual";

/** Quantities are always in units of the base asset; exchange clients convert contracts. */
export interface Instrument {
	id: string;
	marketType: MarketType;
	tickSize: Decimal;
	lotSize: Decimal;
	/** Smallest order value, in the quote asset. */
	minNotional: Decimal;
	/** Smallest order quantity, in the base asset. Left out means 0. */
	minQuantity?: Decimal;
	/** False while the exchange does not trade it. Left out means true. */
	isLive?: boolean;
}

/** Prices are floating point because candles feed indicators only, never order sizes. */
export interface Candle {
	/** UTC epoch ms, inclusive. */
	openTime: number;
	open: number;
	high: number;
	low: number;
	close: number;
	volume: number;
}

export interface Quote {
	instrumentId: string;
	bid: Decimal;
	ask: Decimal;
	/** Exchange time of the quote, UTC epoch ms. */
	timestamp: number;
}

export interface CandleRequest {
	instrumentId: string;
	interval: CandleInterval;
	/** Open time of the newest candle to return, UTC epoch ms. */
	lastOpenTime: number;
	/** Largest number of candles to return. Intervals without a candle do not count. */
	count: number;
}

export interface MarketData {
	getInstruments(instrumentIds: ReadonlyArray<string>): Promise<Array<Instrument>>;
	/**
	 * Returns the newest candles up to `lastOpenTime`, ordered from oldest to newest. Returns fewer
	 * than `count` only when no more exist, and throws when it cannot tell.
	 */
	getCandles(request: CandleRequest): Promise<Array<Candle>>;
	getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>>;
}

export function midPrice(quote: Quote): Decimal {
	return quote.bid.plus(quote.ask).div(2);
}

/**
 * Price of a market order: the far side of the spread, moved further against the order by
 * `slippageRate`, a fraction, and rounded to the worse tick.
 */
export function expectedFillPrice(
	quote: Quote,
	side: OrderSide,
	slippageRate: Decimal,
	tickSize: Decimal,
): Decimal {
	const price =
		side === "buy"
			? quote.ask.times(slippageRate.plus(1))
			: quote.bid.times(new Decimal(1).minus(slippageRate));
	return roundToWorseTick(price, tickSize, side);
}

export function isFreshQuote(quote: Quote, now: number, maxAgeMs: number): boolean {
	return isValidQuote(quote) && Math.abs(now - quote.timestamp) <= maxAgeMs;
}

/** A quote with a missing side or crossed prices must never set a price. */
export function isValidQuote(quote: Quote): boolean {
	return quote.bid.gt(0) && quote.ask.gte(quote.bid);
}

/**
 * Whether the spread is at most `maxSpread`, a fraction of the mid price. Above it, a quote backs
 * no opening order and values no position, but a reducing order can still fill at it. Without a
 * limit, every spread is allowed.
 */
export function isWithinMaxSpread(quote: Quote, maxSpread: Decimal | undefined): boolean {
	return (
		maxSpread === undefined || quote.ask.minus(quote.bid).lte(midPrice(quote).times(maxSpread))
	);
}

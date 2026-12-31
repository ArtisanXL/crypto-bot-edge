import type { Decimal } from "./decimal.ts";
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
	count: number;
}

export interface MarketData {
	getInstruments(instrumentIds: ReadonlyArray<string>): Promise<Array<Instrument>>;
	/** Returns candles ordered from oldest to newest. */
	getCandles(request: CandleRequest): Promise<Array<Candle>>;
	getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>>;
}

export function midPrice(quote: Quote): Decimal {
	return quote.bid.plus(quote.ask).div(2);
}

/** A quote with a missing side or crossed prices must never set a price. */
export function isValidQuote(quote: Quote): boolean {
	return quote.bid.gt(0) && quote.ask.gte(quote.bid);
}

import type {
	Candle,
	CandleRequest,
	Clock,
	Instrument,
	MarketData,
	Quote,
	Strategy,
} from "@crypto-bot-edge/core";
import { DAY_MS, Decimal, lastClosedOpenTime } from "@crypto-bot-edge/core";
import { z } from "zod";
import { DECISION_DELAY_MS } from "./backtest.ts";

/** The day's opening price is used until this long after 00:00 UTC, and its close from then on. */
const CLOSE_OFFSET_MS = DAY_MS - 60_000;

/** A decision tick just after the previous close, and a valuation tick just before the next one. */
export const DAILY_TICKS = [DECISION_DELAY_MS, CLOSE_OFFSET_MS];

/** `[openTime, open, high, low, close, base volume]`, with `openTime` in UTC epoch ms. */
const candleSchema = z.tuple([
	z.int(),
	z.number().positive(),
	z.number().positive(),
	z.number().positive(),
	z.number().positive(),
	z.number().min(0),
]);

export const datasetSchema = z.object({
	source: z.string(),
	fetchedAt: z.string(),
	selection: z.object({
		rule: z.string(),
		symbolsConsidered: z.int(),
		symbolsNoLongerTrading: z.int(),
		eligible: z.int(),
	}),
	/** Largest first, by the selection rule. */
	instruments: z.array(
		z.object({
			id: z.string(),
			medianDailyQuoteVolume: z.number(),
			tickSize: z.string(),
			lotSize: z.string(),
			minNotional: z.string(),
			/** Days without a candle inside the series, filled with the previous close. */
			filledDays: z.int(),
			candles: z.array(candleSchema).min(1),
		}),
	),
});
export type Dataset = z.output<typeof datasetSchema>;
type RawCandle = z.output<typeof candleSchema>;

/** Inserts flat, zero-volume candles for missing days. Throws when candles are out of order. */
export function fillMissingDays(candles: ReadonlyArray<RawCandle>): Array<RawCandle> {
	const filled: Array<RawCandle> = [];
	for (const candle of candles) {
		const previous = filled.at(-1);
		if (previous && candle[0] <= previous[0]) {
			throw new Error("Candles are out of order");
		}
		for (let time = (previous?.[0] ?? candle[0]) + DAY_MS; time < candle[0]; time += DAY_MS) {
			const close = previous?.[4] ?? candle[1];
			filled.push([time, close, close, close, close, 0]);
		}
		filled.push(candle);
	}
	return filled;
}

/**
 * Replays recorded daily candles. Quotes have no spread: put half of it into the slippage rate.
 * After its last candle, an instrument stays frozen at its last close; use `withDelistings` so
 * that no strategy holds one by then.
 */
export class HistoricalMarketData implements MarketData {
	readonly #clock: Clock;
	readonly #series: ReadonlyMap<
		string,
		{ instrument: Instrument; candles: ReadonlyArray<RawCandle>; firstOpenTime: number }
	>;

	constructor(dataset: Dataset, clock: Clock) {
		this.#clock = clock;
		this.#series = new Map(
			dataset.instruments.map((item) => [
				item.id,
				{
					candles: item.candles,
					firstOpenTime: item.candles[0]?.[0] ?? 0,
					instrument: {
						id: item.id,
						marketType: "spot",
						tickSize: new Decimal(item.tickSize),
						lotSize: new Decimal(item.lotSize),
						minNotional: new Decimal(item.minNotional),
					},
				},
			]),
		);
	}

	async getInstruments(instrumentIds: ReadonlyArray<string>): Promise<Array<Instrument>> {
		return instrumentIds.map((id) => this.#get(id).instrument);
	}

	async getCandles(request: CandleRequest): Promise<Array<Candle>> {
		if (request.interval !== "1d") {
			throw new Error("Only daily candles are recorded");
		}
		if (request.lastOpenTime > lastClosedOpenTime(this.#clock.now(), "1d")) {
			throw new Error("Requested a candle that is not closed yet");
		}
		return Array.from({ length: request.count }, (_, index) => {
			const openTime = request.lastOpenTime - (request.count - 1 - index) * DAY_MS;
			const [, open, high, low, close, volume] = this.#candleAt(request.instrumentId, openTime);
			return { openTime, open, high, low, close, volume };
		});
	}

	async getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>> {
		const timestamp = this.#clock.now();
		const day = Math.floor(timestamp / DAY_MS) * DAY_MS;
		return instrumentIds.map((instrumentId) => {
			const [, open, , , close] = this.#candleAt(instrumentId, day);
			const price = new Decimal(timestamp - day < CLOSE_OFFSET_MS ? open : close);
			return { instrumentId, bid: price, ask: price, timestamp };
		});
	}

	#get(id: string) {
		const series = this.#series.get(id);
		if (!series) {
			throw new Error(`Unknown instrument ${id}`);
		}
		return series;
	}

	#candleAt(id: string, openTime: number): RawCandle {
		const { candles, firstOpenTime } = this.#get(id);
		const index = (openTime - firstOpenTime) / DAY_MS;
		const candle = candles[index];
		if (candle) {
			return candle;
		}
		const last = candles.at(-1);
		if (index < 0 || !last) {
			throw new Error(`No recorded price for ${id} on ${new Date(openTime).toISOString()}`);
		}
		return [openTime, last[4], last[4], last[4], last[4], 0];
	}
}

/**
 * Sells an instrument at the open of its last recorded day and never buys it back. This assumes
 * that the exchange announced the delisting, or that the crash that caused it is in the candles.
 */
export function withDelistings(strategy: Strategy, dataset: Dataset, to: number): Strategy {
	const lastOpenTimes = new Map(
		dataset.instruments.map((item) => [item.id, item.candles.at(-1)?.[0] ?? 0]),
	);
	return {
		...strategy,
		decide: (input) => {
			const { targets, state } = strategy.decide(input);
			const allowed = [...targets].map(([id, weight]): [string, number] => {
				const lastOpenTime = lastOpenTimes.get(id) ?? 0;
				const executionDay = (input.candles.get(id)?.at(-1)?.openTime ?? 0) + DAY_MS;
				const isDelisted = lastOpenTime < to - DAY_MS && executionDay >= lastOpenTime;
				return [id, isDelisted ? 0 : weight];
			});
			return { targets: new Map(allowed), state };
		},
	};
}

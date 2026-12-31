import type {
	Candle,
	CandleRequest,
	Clock,
	Instrument,
	MarketData,
	Quote,
} from "@crypto-bot-edge/core";
import { DAY_MS, Decimal, lastClosedOpenTime, ZERO } from "@crypto-bot-edge/core";

const MINUTE_MS = 60_000;
/** Time after 00:00 UTC at which the trades from 00:05 to 00:35 are complete. */
export const FILL_OFFSET_MS = 35 * MINUTE_MS;
/** Time after 00:00 UTC from which the day's close is used, to value positions only. */
export const VALUATION_OFFSET_MS = DAY_MS - MINUTE_MS;
const FILL_WINDOW_START_MS = 5 * MINUTE_MS;
/** Length of the candles that the fill price is made of. */
export const FILL_CANDLE_MS = 5 * MINUTE_MS;

/** Longest run of missing daily candles after which an instrument can still return. */
export const MAX_MISSING_CANDLES = 7;

/** Traded volume of one 5-minute candle. */
export interface RecordedVolume {
	/** UTC epoch ms, inclusive. */
	openTime: number;
	/** In the base asset, as a decimal string. */
	baseVolume: string;
	/** In the quote asset, as a decimal string. */
	quoteVolume: string;
}

export interface RecordedInstrument extends Instrument {
	/** Daily candles, open at 00:00 UTC. Missing days are left out. */
	candles: ReadonlyArray<Candle>;
	/** 5-minute candles. Only those that open from 00:05 to 00:30 UTC are used. */
	fillVolumes: ReadonlyArray<RecordedVolume>;
}

interface RecordedSeries {
	instrument: Instrument;
	candles: ReadonlyMap<number, Candle>;
	/** Volume-weighted price from 00:05 to 00:35 UTC, by the start of the day. */
	fillPrices: ReadonlyMap<number, Decimal>;
}

/** Whether a 5-minute candle that opens at `openTime`, in UTC epoch ms, is part of the fill price. */
export function isInFillWindow(openTime: number): boolean {
	const offset = openTime % DAY_MS;
	return offset >= FILL_WINDOW_START_MS && offset < FILL_OFFSET_MS;
}

function fillPricesByDay(volumes: ReadonlyArray<RecordedVolume>): Map<number, Decimal> {
	const totals = new Map<number, { base: Decimal; quote: Decimal }>();
	for (const { openTime, baseVolume, quoteVolume } of volumes) {
		if (isInFillWindow(openTime)) {
			const day = Math.floor(openTime / DAY_MS) * DAY_MS;
			const total = totals.get(day) ?? { base: ZERO, quote: ZERO };
			totals.set(day, {
				base: total.base.plus(baseVolume),
				quote: total.quote.plus(quoteVolume),
			});
		}
	}
	return new Map(
		[...totals].flatMap(([day, { base, quote }]) =>
			base.gt(0) ? [[day, quote.div(base)] as const] : [],
		),
	);
}

/**
 * Replays recorded prices against a simulated clock. Quotes have no spread, so put half of it
 * into the slippage rate. From 00:35 UTC the quote is the volume-weighted price of 00:05 to 00:35,
 * and from 23:59 UTC the day's close. An instrument without a price at that time gets no quote.
 */
export class RecordedMarketData implements MarketData {
	readonly #clock: Clock;
	readonly #series: ReadonlyMap<string, RecordedSeries>;

	constructor(instruments: ReadonlyArray<RecordedInstrument>, clock: Clock) {
		this.#clock = clock;
		this.#series = new Map(
			instruments.map(({ candles, fillVolumes, ...instrument }) => [
				instrument.id,
				{
					instrument,
					candles: new Map(candles.map((candle) => [candle.openTime, candle])),
					fillPrices: fillPricesByDay(fillVolumes),
				},
			]),
		);
	}

	async getInstruments(instrumentIds: ReadonlyArray<string>): Promise<Array<Instrument>> {
		return instrumentIds.map((id) => this.#get(id).instrument);
	}

	async getCandles(request: CandleRequest): Promise<Array<Candle>> {
		const { instrumentId, interval, lastOpenTime, count } = request;
		if (interval !== "1d") {
			throw new Error("Only daily candles are recorded");
		}
		if (lastOpenTime > lastClosedOpenTime(this.#clock.now(), interval)) {
			throw new Error("Requested a candle that is not closed yet");
		}
		return [...this.#get(instrumentId).candles.values()]
			.filter(({ openTime }) => openTime <= lastOpenTime)
			.slice(-count);
	}

	async getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>> {
		const now = this.#clock.now();
		const day = Math.floor(now / DAY_MS) * DAY_MS;
		if (now < day + FILL_OFFSET_MS) {
			throw new Error("There are no recorded quotes before 00:35 UTC");
		}
		const isValuation = now >= day + VALUATION_OFFSET_MS;
		const timestamp = day + (isValuation ? VALUATION_OFFSET_MS : FILL_OFFSET_MS);
		return instrumentIds.flatMap((instrumentId) => {
			const { candles } = this.#get(instrumentId);
			const close = candles.get(day)?.close;
			const price = isValuation ? close && new Decimal(close) : this.#fillPrice(instrumentId, day);
			return price ? [{ instrumentId, bid: price, ask: price, timestamp }] : [];
		});
	}

	/** Whether an instrument that can still return has no fill price today. */
	isHalted(instrumentId: string): boolean {
		const today = Math.floor(this.#clock.now() / DAY_MS) * DAY_MS;
		return (
			this.#isListed(instrumentId) &&
			!this.isDelisted(instrumentId) &&
			this.#fillPrice(instrumentId, today) === undefined
		);
	}

	/**
	 * Whether more than `MAX_MISSING_CANDLES` of the newest closed daily candles of a listed
	 * instrument are missing.
	 */
	isDelisted(instrumentId: string): boolean {
		const { candles } = this.#get(instrumentId);
		const newest = lastClosedOpenTime(this.#clock.now(), "1d");
		return (
			this.#isListed(instrumentId) &&
			Array.from({ length: MAX_MISSING_CANDLES + 1 }, (_, age) => newest - age * DAY_MS).every(
				(openTime) => !candles.has(openTime),
			)
		);
	}

	/** Whether the first daily candle has closed. */
	#isListed(instrumentId: string): boolean {
		const [firstOpenTime = Infinity] = this.#get(instrumentId).candles.keys();
		return firstOpenTime <= lastClosedOpenTime(this.#clock.now(), "1d");
	}

	/** Undefined when `day` has no trades in the fill window, or the day before has no candle. */
	#fillPrice(instrumentId: string, day: number): Decimal | undefined {
		const { candles, fillPrices } = this.#get(instrumentId);
		return candles.has(day - DAY_MS) ? fillPrices.get(day) : undefined;
	}

	#get(id: string): RecordedSeries {
		const series = this.#series.get(id);
		if (!series) {
			throw new Error(`Unknown instrument ${id}`);
		}
		return series;
	}
}

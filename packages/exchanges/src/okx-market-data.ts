import type {
	Candle,
	CandleInterval,
	CandleRequest,
	Clock,
	Instrument,
	MarketData,
	Quote,
} from "@crypto-bot-edge/core";
import {
	DAY_MS,
	Decimal,
	intervalMs,
	isValidQuote,
	lastClosedOpenTime,
	UNIVERSE_EXCLUSIONS,
	ZERO,
} from "@crypto-bot-edge/core";
import { z } from "zod";
import type { RequestCounts } from "./okx-rest.ts";
import { OKX_EXCLUSIONS } from "./okx-exclusions.ts";
import { OkxRest } from "./okx-rest.ts";
import type { RecordedVolume } from "./recorded-market-data.ts";
import { SharedAnswer } from "./shared-answer.ts";

const MAX_PAGE_SIZE = 300;
const QUOTES_MAX_AGE_MS = 5000;
const INSTRUMENTS_MAX_AGE_MS = DAY_MS;
/** Number of instruments whose quote ages are measured. */
const MEASURED_COUNT = 50;
const QUOTE_ASSET = "USDT";
/** `instCategory` of cryptocurrencies. Stocks, commodities, currencies and bonds have others. */
const CRYPTO_CATEGORY = "1";
/** In USDT. OKX publishes only a minimum quantity, so this is the minimum of the backtest. */
const MIN_NOTIONAL = new Decimal(5);

/** All of them open at a multiple of their length in UTC. Plain `1D` opens at 00:00 UTC+8. */
const BARS: Record<CandleInterval, string> = { "5m": "5m", "1h": "1H", "4h": "4H", "1d": "1Dutc" };

const decimalString = z.string().regex(/^\d+(\.\d+)?$/u, "Expected a plain decimal string");
const price = decimalString.transform(Number).pipe(z.number().positive());
const time = z
	.string()
	.regex(/^\d{13}$/u, "Expected epoch ms")
	.transform(Number);

const candleRowSchema = z
	.tuple([
		time,
		price,
		price,
		price,
		price,
		decimalString,
		z.string(),
		decimalString,
		z.literal("1", "The candle is not completed"),
	])
	.transform(([openTime, open, high, low, close, baseVolume, , quoteVolume]): OkxCandle => ({
		openTime,
		open,
		high,
		low,
		close,
		volume: Number(baseVolume),
		baseVolume,
		quoteVolume,
	}));

const listedSchema = z.looseObject({ instId: z.string().min(1) });
type Listed = z.infer<typeof listedSchema>;

const emptyPrice = z.literal("").transform(() => ZERO);
const quotePrice = z.union([emptyPrice, decimalString.transform((value) => new Decimal(value))]);
const tickerSchema = z.object({ bidPx: quotePrice, askPx: quotePrice, ts: time });

const activitySchema = z.object({ ts: time, volCcy24h: decimalString.transform(Number) });

const step = decimalString
	.transform((value) => new Decimal(value))
	.refine((value) => value.gt(0), "Expected a positive value");
const instrumentSchema = z.object({
	quoteCcy: z.literal(QUOTE_ASSET),
	tickSz: step,
	lotSz: step,
	minSz: step,
	state: z.string(),
});

const stateSchema = z.object({ state: z.string().min(1) });
const listingSchema = stateSchema.extend({ quoteCcy: z.string(), instCategory: z.string() });
const measuredSchema = listingSchema.extend({ baseCcy: z.string() });
const liveListingSchema = z.object({ baseCcy: z.string().min(1), listTime: time });

function parse<T>(schema: z.ZodType<T>, value: unknown, name: string): T {
	const result = schema.safeParse(value);
	if (!result.success) {
		const [issue] = result.error.issues;
		throw new Error(`Invalid ${name}: ${issue?.path.join(".")} ${issue?.message}`);
	}
	return result.data;
}

/** Null when a field is unusable, so that one bad entry does not cost the quotes of the others. */
function parseQuote(ticker: Listed): Quote | null {
	const { data } = tickerSchema.safeParse(ticker);
	return data
		? { instrumentId: ticker.instId, bid: data.bidPx, ask: data.askPx, timestamp: data.ts }
		: null;
}

function parseInstrument(listed: Listed): Required<Instrument> {
	const rules = parse(instrumentSchema, listed, `instrument ${listed.instId}`);
	return {
		id: listed.instId,
		marketType: "spot",
		tickSize: rules.tickSz,
		lotSize: rules.lotSz,
		minQuantity: rules.minSz,
		minNotional: MIN_NOTIONAL,
		isLive: isLiveState(rules),
	};
}

function isCryptoListing({ quoteCcy, instCategory }: z.infer<typeof listingSchema>): boolean {
	return quoteCcy === QUOTE_ASSET && instCategory === CRYPTO_CATEGORY;
}

function isExcluded(baseAsset: string): boolean {
	return UNIVERSE_EXCLUSIONS.assets.has(baseAsset) || OKX_EXCLUSIONS.assets.has(baseAsset);
}

function isLiveState({ state }: { state: string }): boolean {
	return state === "live";
}

/** A candle with its exact volumes. */
export interface OkxCandle extends Candle, RecordedVolume {}

/** A spot instrument that OKX trades now. */
export interface OkxListing {
	instrumentId: string;
	baseAsset: string;
	quoteAsset: string;
	/** UTC epoch ms. OKX does not say that it is the time of the first trade. */
	listTime: number;
}

export interface OkxMarketDataOptions {
	clock: Clock;
}

/** How OKX answered since the last measurement. */
export interface OkxMeasurement {
	requests: RequestCounts;
	/**
	 * Age of each quote when it arrived, in milliseconds by instrument id, for the 50 live USDT
	 * instruments with the largest volume of the last 24 hours that OKX classifies as crypto and no
	 * exclusion list names. Empty without new quotes, and while no such instrument is known.
	 */
	quoteAgesMs: Record<string, number>;
}

export interface AbortOptions {
	/** Ends the call, with its running requests and its waits for a retry. */
	signal?: AbortSignal | undefined;
}

/**
 * Real prices of OKX's USDT spot market, from its public REST API. Use one object per account,
 * because it limits only its own requests.
 */
export class OkxMarketData implements MarketData {
	readonly #clock: Clock;
	readonly #rest = new OkxRest();
	readonly #tickers: SharedAnswer<ReadonlyMap<string, Listed>>;
	readonly #instruments: SharedAnswer<ReadonlyMap<string, Listed>>;
	/** When the newest quotes that were measured arrived, UTC epoch ms. */
	#measuredQuotesTime: number | null = null;

	constructor({ clock }: OkxMarketDataOptions) {
		this.#clock = clock;
		this.#tickers = new SharedAnswer(
			async (signal) => this.#getListed("/market/tickers", signal),
			QUOTES_MAX_AGE_MS,
			clock,
		);
		this.#instruments = new SharedAnswer(
			async (signal) => this.#getListed("/public/instruments", signal),
			INSTRUMENTS_MAX_AGE_MS,
			clock,
		);
	}

	/** Throws for an instrument that OKX does not list. The list is at most 24 hours old. */
	async getInstruments(
		instrumentIds: ReadonlyArray<string>,
		{ signal }: AbortOptions = {},
	): Promise<Array<Required<Instrument>>> {
		const instruments = await this.#instruments.get(signal);
		return instrumentIds.map((id) => {
			const listed = instruments.get(id);
			if (!listed) {
				throw new Error(`OKX does not list ${id}`);
			}
			return parseInstrument(listed);
		});
	}

	/**
	 * Whether OKX lists the instrument and trades it. Throws when the list cannot be loaded, so that
	 * an outage never looks like a delisting. The list is at most 24 hours old.
	 */
	async isLive(instrumentId: string, { signal }: AbortOptions = {}): Promise<boolean> {
		const listed = (await this.#instruments.get(signal)).get(instrumentId);
		return (
			listed !== undefined && isLiveState(parse(stateSchema, listed, `instrument ${instrumentId}`))
		);
	}

	/**
	 * Returns every USDT instrument that OKX classifies as crypto. Those in any other state than live are
	 * only named in `unavailable`. The list is at most 24 hours old.
	 */
	async getCryptoInstruments({ signal }: AbortOptions = {}): Promise<{
		live: Array<OkxListing>;
		unavailable: Array<string>;
	}> {
		const live: Array<OkxListing> = [];
		const unavailable: Array<string> = [];
		for (const [instrumentId, listed] of await this.#instruments.get(signal)) {
			const name = `instrument ${instrumentId}`;
			const listing = parse(listingSchema, listed, name);
			if (!isCryptoListing(listing)) {
				continue;
			}
			if (isLiveState(listing)) {
				const { baseCcy, listTime } = parse(liveListingSchema, listed, name);
				live.push({ instrumentId, baseAsset: baseCcy, quoteAsset: QUOTE_ASSET, listTime });
			} else {
				unavailable.push(instrumentId);
			}
		}
		return { live, unavailable };
	}

	/**
	 * Leaves out an instrument without a valid quote. Calls within 5 seconds share one answer, so the
	 * caller must judge the age by the time of OKX in each quote.
	 */
	async getQuotes(
		instrumentIds: ReadonlyArray<string>,
		{ signal }: AbortOptions = {},
	): Promise<Array<Quote>> {
		const tickers = await this.#tickers.get(signal);
		return instrumentIds.flatMap((id) => {
			const ticker = tickers.get(id);
			const quote = ticker && parseQuote(ticker);
			return quote && isValidQuote(quote) ? [quote] : [];
		});
	}

	/**
	 * Also throws when OKX has not completed a requested candle yet. A time without a candle stays a
	 * gap, because OKX does not say why it has none.
	 */
	async getCandles(
		request: CandleRequest,
		{ signal }: AbortOptions = {},
	): Promise<Array<OkxCandle>> {
		const { instrumentId, interval, lastOpenTime, count } = request;
		if (lastOpenTime > lastClosedOpenTime(this.#clock.now(), interval)) {
			throw new Error("Requested a candle that is not closed yet");
		}
		const newestFirst: Array<OkxCandle> = [];
		let before = lastOpenTime + intervalMs(interval);
		let isLastPageFull = true;
		while (newestFirst.length < count) {
			const limit = Math.min(MAX_PAGE_SIZE, count - newestFirst.length);
			const page = await this.#getCandlePage(instrumentId, interval, before, limit, signal);
			const oldest = page.at(-1);
			if (!oldest) {
				break;
			}
			if (!isLastPageFull) {
				throw new Error(`Incomplete page of candles for ${instrumentId}`);
			}
			newestFirst.push(...page);
			before = oldest.openTime;
			isLastPageFull = page.length === limit;
		}
		return newestFirst.toReversed();
	}

	/** Returns up to `limit` candles that open before `before`, from newest to oldest. */
	async #getCandlePage(
		instrumentId: string,
		interval: CandleInterval,
		before: number,
		limit: number,
		signal: AbortSignal | undefined,
	): Promise<Array<OkxCandle>> {
		const params = {
			instId: instrumentId,
			bar: BARS[interval],
			after: String(before),
			limit: String(limit),
		};
		const rows = await this.#rest.get("/market/history-candles", params, signal);
		const page = parse(z.array(candleRowSchema).max(limit), rows, `candles for ${instrumentId}`);
		const isInOrder = page.every(
			({ openTime }, index) =>
				openTime % intervalMs(interval) === 0 && openTime < (page[index - 1]?.openTime ?? before),
		);
		if (!isInOrder) {
			throw new Error(`Unexpected candle times for ${instrumentId}`);
		}
		return page;
	}

	/** Sends no request, and never throws because of an unreadable entry. */
	takeMeasurement(): OkxMeasurement {
		const requests = this.#rest.takeCounts();
		const tickers = this.#tickers.latest;
		const instruments = this.#instruments.latest;
		if (!tickers || !instruments || tickers.time === this.#measuredQuotesTime) {
			return { requests, quoteAgesMs: {} };
		}
		this.#measuredQuotesTime = tickers.time;
		const measured = [...tickers.answer].flatMap(([id, ticker]) => {
			const listing = measuredSchema.safeParse(instruments.answer.get(id)).data;
			const activity = activitySchema.safeParse(ticker).data;
			const isMeasured =
				listing && isCryptoListing(listing) && isLiveState(listing) && !isExcluded(listing.baseCcy);
			return isMeasured && activity
				? [{ id, volume: activity.volCcy24h, ageMs: tickers.time - activity.ts }]
				: [];
		});
		const largest = measured.toSorted((a, b) => b.volume - a.volume).slice(0, MEASURED_COUNT);
		return {
			requests,
			quoteAgesMs: Object.fromEntries(largest.map(({ id, ageMs }) => [id, ageMs])),
		};
	}

	/** Returns every spot instrument by id. Single entries are checked when they are used. */
	async #getListed(path: string, signal: AbortSignal): Promise<ReadonlyMap<string, Listed>> {
		const entries = await this.#rest.get(path, { instType: "SPOT" }, signal);
		const listed = parse(z.array(listedSchema).min(1), entries, `list from ${path}`);
		return new Map(listed.map((entry) => [entry.instId, entry]));
	}
}

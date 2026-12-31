import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { DAY_MS } from "@crypto-bot-edge/core";
import { z } from "zod";
import type { Dataset } from "./history.ts";
import { fillMissingDays } from "./history.ts";

/** Binance's public host for market data only. It needs no API key. */
const BASE_URL = "https://data-api.binance.vision";
const HISTORY_START = Date.UTC(2020, 0, 1);
const SELECTION_DAY = Date.UTC(2021, 0, 1);
const UNIVERSE_SIZE = 12;
const MAX_ATTEMPTS = 5;
const REQUEST_PAUSE_MS = 60;

/** Stablecoins, fiat, gold and wrapped tokens that had a USDT pair by the selection day. */
const EXCLUDED_ASSETS = new Set(
	"AUD BUSD DAI EUR GBP PAX PAXG SUSD TUSD USDC USDP USDS USDSB WBTC WNXM BTCST".split(" "),
);
const LEVERAGED_TOKEN = /(?:UP|DOWN|BULL|BEAR)$/u;

const exchangeInfoSchema = z.object({
	symbols: z.array(
		z.object({
			symbol: z.string(),
			status: z.string(),
			baseAsset: z.string(),
			quoteAsset: z.string(),
			filters: z.array(z.looseObject({ filterType: z.string() })),
		}),
	),
});
type SymbolInfo = z.output<typeof exchangeInfoSchema>["symbols"][number];

/** Open time, open, high, low, close, base volume, close time, quote volume, and unused fields. */
const klineSchema = z
	.tuple([z.int(), z.string(), z.string(), z.string(), z.string(), z.string(), z.int(), z.string()])
	.rest(z.unknown());

/** Retries timeouts, rate limits and server errors. Other refusals fail at once. */
async function getJson<T>(path: string, schema: z.ZodType<T>): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		const response = await fetch(BASE_URL + path, { signal: AbortSignal.timeout(30_000) }).catch(
			String,
		);
		if (typeof response !== "string" && response.ok) {
			return schema.parse(await response.json());
		}
		const status = typeof response === "string" ? null : response.status;
		const isRetryable = status === null || status === 429 || status >= 500;
		if (!isRetryable || attempt === MAX_ATTEMPTS) {
			throw new Error(`${path} failed: ${status ?? String(response)}`);
		}
		await sleep(2 ** attempt * 1000 * (0.5 + Math.random()));
	}
}

async function getDailyKlines(symbol: string, from: number, to: number) {
	const klines: Array<z.output<typeof klineSchema>> = [];
	for (let start = from; start < to;) {
		const query = `symbol=${symbol}&interval=1d&limit=1000&startTime=${start}&endTime=${to - 1}`;
		const page = await getJson(`/api/v3/klines?${query}`, z.array(klineSchema));
		klines.push(...page);
		const last = page.at(-1);
		if (!last || page.length < 1000) {
			break;
		}
		start = last[0] + DAY_MS;
		await sleep(REQUEST_PAUSE_MS);
	}
	return klines.filter((kline) => kline[6] < to);
}

function median(values: ReadonlyArray<number>): number {
	const sorted = values.toSorted((left, right) => left - right);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? (sorted[middle] ?? 0)
		: ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** A trading rule as a plain decimal string. */
function filterValue(info: SymbolInfo, types: ReadonlyArray<string>, key: string): string {
	const value = info.filters.find((filter) => types.includes(filter.filterType))?.[key];
	const parsed = z.string().safeParse(value);
	if (!parsed.success || Number(parsed.data) <= 0) {
		throw new Error(`${info.symbol} has no usable ${key}`);
	}
	return parsed.data;
}

const { values } = parseArgs({
	options: { out: { type: "string", default: "data/trend-basket.json" }, to: { type: "string" } },
});
const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
const to = values.to ? Date.parse(`${values.to}T00:00:00Z`) : today;
if (!Number.isFinite(to) || to > today) {
	throw new TypeError("--to must be a UTC date, YYYY-MM-DD, that is not in the future");
}

const { symbols } = await getJson(
	"/api/v3/exchangeInfo?showPermissionSets=false",
	exchangeInfoSchema,
);
const considered = symbols.filter(
	(info) =>
		info.quoteAsset === "USDT" &&
		!EXCLUDED_ASSETS.has(info.baseAsset) &&
		!LEVERAGED_TOKEN.test(info.baseAsset),
);
console.error(`Checking ${considered.length} USDT pairs`);

const eligible: Array<{ info: SymbolInfo; medianDailyQuoteVolume: number }> = [];
for (const info of considered) {
	const klines = await getDailyKlines(info.symbol, HISTORY_START, SELECTION_DAY);
	const recent = klines.filter((kline) => kline[0] >= SELECTION_DAY - 30 * DAY_MS);
	if (klines[0] && klines[0][0] <= HISTORY_START + DAY_MS && recent.length === 30) {
		const volumes = recent.map((kline) => Number(kline[7]));
		eligible.push({ info, medianDailyQuoteVolume: median(volumes) });
	}
	await sleep(REQUEST_PAUSE_MS);
}
eligible.sort((left, right) => right.medianDailyQuoteVolume - left.medianDailyQuoteVolume);

const instruments: Dataset["instruments"] = [];
for (const { info, medianDailyQuoteVolume } of eligible.slice(0, UNIVERSE_SIZE)) {
	const klines = await getDailyKlines(info.symbol, HISTORY_START, to);
	const candles = fillMissingDays(
		klines.map((kline) => [
			kline[0],
			Number(kline[1]),
			Number(kline[2]),
			Number(kline[3]),
			Number(kline[4]),
			Number(kline[5]),
		]),
	);
	instruments.push({
		id: `${info.baseAsset}-USDT`,
		medianDailyQuoteVolume,
		tickSize: filterValue(info, ["PRICE_FILTER"], "tickSize"),
		lotSize: filterValue(info, ["LOT_SIZE"], "stepSize"),
		minNotional: filterValue(info, ["NOTIONAL", "MIN_NOTIONAL"], "minNotional"),
		filledDays: candles.length - klines.length,
		candles,
	});
}

const dataset: Dataset = {
	source: `${BASE_URL}/api/v3/klines, interval 1d, UTC`,
	fetchedAt: new Date().toISOString(),
	selection: {
		rule: `Top ${UNIVERSE_SIZE} USDT pairs by median daily quote volume over the 30 days before 2021-01-01, listed since 2020-01-02 or earlier, without stablecoins, fiat, gold, wrapped or leveraged tokens`,
		symbolsConsidered: considered.length,
		symbolsNoLongerTrading: considered.filter((info) => info.status !== "TRADING").length,
		eligible: eligible.length,
	},
	instruments,
};
mkdirSync(dirname(values.out), { recursive: true });
writeFileSync(values.out, JSON.stringify(dataset));
console.error(
	JSON.stringify(
		{
			...dataset,
			nextInRanking: eligible
				.slice(UNIVERSE_SIZE, UNIVERSE_SIZE + 5)
				.map(({ info }) => info.symbol),
			instruments: instruments.map(({ candles, ...rest }) => ({
				...rest,
				first: new Date(candles[0]?.[0] ?? 0).toISOString().slice(0, 10),
				last: new Date(candles.at(-1)?.[0] ?? 0).toISOString().slice(0, 10),
			})),
		},
		null,
		2,
	),
);

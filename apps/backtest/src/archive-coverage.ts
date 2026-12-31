import { DAY_MS, utcDay } from "@crypto-bot-edge/core";
import { parseCandles, readZippedText } from "./archive.ts";
import type { TradingDay } from "./archive.ts";
import type { Dataset } from "./dataset.ts";
import type { Registration } from "./registration.ts";

type DelistedPair = Registration["delistedPairs"][number];

/** Consecutive UTC days without data. */
export interface MissingDays {
	firstMissingDay: string;
	days: number;
}

export interface PairCoverage {
	symbol: string;
	/** `ends-early`: the archive stops more than one day before the registered last trading day. */
	status: "present" | "absent" | "ends-early" | "error";
	registeredLastDay: string;
	/** UTC days with at least one trade, or null when there are none. */
	firstDay: string | null;
	lastDay: string | null;
	/** Runs of days without trades between the first and the last day. */
	gaps: Array<MissingDays>;
	error: string | null;
}

/** Finds the days between neighboring times. The times are UTC day starts in ascending order. */
export function findMissingDays(times: ReadonlyArray<number>): Array<MissingDays> {
	return times.slice(1).flatMap((time, index) => {
		const previous = times[index] ?? time;
		const missing = (time - previous) / DAY_MS - 1;
		return missing > 0 ? [{ firstMissingDay: utcDay(previous + DAY_MS), days: missing }] : [];
	});
}

/** Compares the days in the archive with the registered last trading day of a pair. */
export function describeCoverage(
	pair: DelistedPair,
	days: ReadonlyArray<TradingDay>,
): PairCoverage {
	const end = pair.tickerReusedOn === null ? Infinity : Date.parse(pair.tickerReusedOn);
	const traded = days
		.flatMap((day) => (day.trades > 0 && day.openTime < end ? [day.openTime] : []))
		.toSorted((left, right) => left - right);
	const first = traded[0];
	const last = traded.at(-1);
	const base = { symbol: pair.symbol, registeredLastDay: pair.lastTradingDay, error: null };
	if (first === undefined || last === undefined) {
		return { ...base, status: "absent", firstDay: null, lastDay: null, gaps: [] };
	}
	return {
		...base,
		status: last < Date.parse(pair.lastTradingDay) - DAY_MS ? "ends-early" : "present",
		firstDay: utcDay(first),
		lastDay: utcDay(last),
		gaps: findMissingDays(traded),
	};
}

/** An id such as `ABC-USDT` or `ABC-USDT:2022-05-31` belongs to the symbol `ABCUSDT`. */
function symbolOf(instrumentId: string): string {
	return (instrumentId.split(":")[0] ?? "").replace("-", "");
}

/**
 * Symbols of the registered pairs that a dataset lacks or that end early in it. All instruments of
 * a pair count, because a long gap splits it into several.
 */
export function findMissingPairs(
	{ instruments }: Pick<Dataset, "instruments">,
	pairs: ReadonlyArray<DelistedPair>,
): Array<string> {
	return pairs.flatMap((pair) => {
		const days = instruments
			.filter(({ id }) => symbolOf(id) === pair.symbol)
			.flatMap(({ candles }) => candles.map(([openTime]) => ({ openTime, trades: 1 })));
		return describeCoverage(pair, days).status === "present" ? [] : [pair.symbol];
	});
}

/** Months from `first` to `last`, both included, as `YYYY-MM`. */
export function monthsBetween(first: string, last: string): Array<string> {
	const months: Array<string> = [];
	for (let time = Date.parse(`${first.slice(0, 7)}-01`); utcDay(time) <= last;) {
		months.push(utcDay(time).slice(0, 7));
		const date = new Date(time);
		time = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1);
	}
	return months;
}

function daysOfMonth(month: string): Array<string> {
	const first = Date.parse(`${month}-01`);
	return Array.from({ length: 31 }, (_, index) => utcDay(first + index * DAY_MS)).filter((day) =>
		day.startsWith(month),
	);
}

/**
 * Checks one delisted pair against the archive, from the first registered day to its last month.
 * The daily files are used when the monthly file of the last month does not exist.
 */
export async function checkPair(
	pair: DelistedPair,
	firstDay: string,
	getFile: (path: string) => Promise<Uint8Array | null>,
): Promise<PairCoverage> {
	const { symbol, lastTradingDay } = pair;
	const read = async (kind: "monthly" | "daily", date: string) => {
		const file = await getFile(`${kind}/klines/${symbol}/1d/${symbol}-1d-${date}.zip`);
		return file && parseCandles(readZippedText(file), "1d");
	};
	try {
		const days: Array<TradingDay> = [];
		for (const month of monthsBetween(firstDay, lastTradingDay)) {
			const monthly = await read("monthly", month);
			if (monthly) {
				days.push(...monthly);
			} else if (lastTradingDay.startsWith(month)) {
				for (const day of daysOfMonth(month)) {
					days.push(...((await read("daily", day)) ?? []));
				}
			}
		}
		return describeCoverage(pair, days);
	} catch (error) {
		return {
			symbol,
			status: "error",
			registeredLastDay: lastTradingDay,
			firstDay: null,
			lastDay: null,
			gaps: [],
			error: String(error),
		};
	}
}

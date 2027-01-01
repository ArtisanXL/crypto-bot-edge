import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DAY_MS, utcDay } from "@crypto-bot-edge/core";
import { isInFillWindow } from "@crypto-bot-edge/exchanges";
import { toFillVolumes, toInstruments } from "./archive-dataset.ts";
import {
	fetchArchiveFile,
	listArchive,
	parseCandles,
	readZippedText,
	UnexpectedCandleError,
} from "./archive.ts";
import type { ArchiveCandle, ArchiveInterval } from "./archive.ts";
import { datasetSchema } from "./dataset.ts";
import type { Dataset } from "./dataset.ts";
import { findExtremeMoves } from "./extreme-moves.ts";
import type { ExtremeMove } from "./extreme-moves.ts";
import { findFillGaps, findFillRanges } from "./fill-window.ts";
import type { DayRange, FillGap } from "./fill-window.ts";

const PARALLEL_DOWNLOADS = 8;
/** Both days are included. Without a first day, reading starts with the oldest file. */
type ReadRange = Pick<DayRange, "lastDay"> & Partial<DayRange>;

const USDT_PAIR = /^[\p{L}\p{N}]+USDT$/u;

export interface DownloadOptions {
	/** Holds the verified archive files, so that an interrupted download can resume. */
	cacheDirectory: string;
	/** File that receives the dataset. */
	output: string;
	/** First UTC day of the backtest period, as `YYYY-MM-DD`. Daily candles start earlier. */
	firstDay: string;
	/** Last UTC day in the dataset, as `YYYY-MM-DD`. */
	lastDay: string;
	/** UTC day on which a symbol started trading a different asset, by symbol. */
	reusedTickers: ReadonlyMap<string, string>;
	request?: typeof fetch;
	retryDelayMs?: number;
	onProgress?: (finished: number, total: number, interval: ArchiveInterval) => void;
}

/** A base volume that had overflowed in the archive. */
export interface RestoredVolume {
	symbol: string;
	interval: ArchiveInterval;
	/** ISO 8601 in UTC. */
	openTime: string;
	/** Volumes are in the base asset. */
	published: string;
	restored: string;
}

export interface DownloadSummary {
	/** Hash of the dataset file. */
	sha256: string;
	firstDay: string;
	lastDay: string;
	pairs: number;
	instruments: number;
	/** Instruments with a candle on the last day; the others stopped trading earlier. */
	tradedOnLastDay: number;
	/**
	 * Ids of instruments whose last candle is one day before the last day. They were delisted then,
	 * or the archive had not published their last file yet.
	 */
	endedOneDayEarly: Array<string>;
	/** Ids of the instruments that were selected in any month of the period, and Bitcoin. */
	fillInstruments: Array<string>;
	/** Days on which one of them has no candles with trades from 00:05 to 00:35 UTC. */
	fillGaps: Array<FillGap>;
	/** Used candles whose base volume differs from the archive. */
	restoredVolumes: Array<RestoredVolume>;
	/** Moves to check by hand before any result is calculated. */
	extremeMoves: Array<ExtremeMove>;
}

function sha256(content: Uint8Array | string): string {
	return createHash("sha256").update(content).digest("hex");
}

/** The file appears under its name only when it is complete. */
async function writeAtomically(file: string, content: Uint8Array | string): Promise<void> {
	await mkdir(path.dirname(file), { recursive: true });
	await writeFile(`${file}.partial`, content);
	await rename(`${file}.partial`, file);
}

async function readIfPresent(file: string): Promise<Uint8Array | null> {
	return readFile(file).catch((error: unknown) => {
		if (error instanceof Error && "code" in error && error.code === "ENOENT") {
			return null;
		}
		throw error;
	});
}

function matchesChecksum(name: string, content: Uint8Array, checksum: Uint8Array): boolean {
	const [hash, file] = new TextDecoder().decode(checksum).trim().split(/\s+/u);
	return hash === sha256(content) && file === path.basename(name);
}

async function mapInParallel<T, R>(
	items: ReadonlyArray<T>,
	limit: number,
	map: (item: T) => Promise<R>,
): Promise<Array<R>> {
	const results: Array<R> = [];
	const queue = [...items.entries()];
	const work = async () => {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const [index, item] = next;
			try {
				results[index] = await map(item);
			} catch (error) {
				queue.length = 0;
				throw error;
			}
		}
	};
	await Promise.all(Array.from({ length: limit }, work));
	return results;
}

/**
 * Downloads the daily spot candles of every USDT pair in the archive, delisted ones included,
 * and the 5-minute candles of the fill window for each instrument that was ever selected.
 * Writes them as one dataset. An older dataset is removed first, and any failure throws before
 * the new one is written. Unexpected candles of the same interval are
 * collected, so that one error names them all.
 */
export async function downloadDataset(options: DownloadOptions): Promise<DownloadSummary> {
	const { cacheDirectory, output, firstDay, lastDay, request, retryDelayMs } = options;
	if (firstDay > lastDay) {
		throw new Error("The period ends before it starts");
	}

	const list = async (directory: string) => listArchive(directory, request, retryDelayMs);

	const getVerified = async (name: string): Promise<Uint8Array> => {
		const file = path.join(cacheDirectory, name);
		const cached = await readIfPresent(file);
		const cachedChecksum = await readIfPresent(`${file}.CHECKSUM`);
		if (cached && cachedChecksum && matchesChecksum(name, cached, cachedChecksum)) {
			return cached;
		}
		const checksum = await fetchArchiveFile(`${name}.CHECKSUM`, request, retryDelayMs);
		const content = await fetchArchiveFile(name, request, retryDelayMs);
		if (!content || !checksum || !matchesChecksum(name, content, checksum)) {
			throw new Error(`The file or its checksum is missing or wrong: ${name}`);
		}
		await writeAtomically(file, content);
		await writeAtomically(`${file}.CHECKSUM`, checksum);
		return content;
	};

	const listFiles = async (
		kind: "monthly" | "daily",
		symbol: string,
		interval: ArchiveInterval,
		range: ReadRange,
	) => {
		const directory = `${kind}/klines/${symbol}/${interval}/`;
		return (await list(directory)).flatMap((name) => {
			const period = /-(\d{4}-\d{2}(?:-\d{2})?)\.zip$/u.exec(name)?.[1];
			return period !== undefined &&
				period >= (range.firstDay ?? "").slice(0, period.length) &&
				period <= range.lastDay
				? [{ name, period }]
				: [];
		});
	};

	const restoredVolumes: Array<RestoredVolume> = [];
	const problems: Array<string> = [];
	const throwProblems = () => {
		if (problems.length > 0) {
			throw new Error(problems.toSorted().join("\n"));
		}
	};

	const parseFile = (name: string, content: Uint8Array, interval: ArchiveInterval) => {
		try {
			return parseCandles(readZippedText(content), interval);
		} catch (error) {
			if (error instanceof UnexpectedCandleError) {
				problems.push(`${name}\n${error.message}`);
				return [];
			}
			throw error;
		}
	};

	const readCandles = async (
		symbol: string,
		interval: ArchiveInterval,
		range: ReadRange,
	): Promise<Array<ArchiveCandle>> => {
		const candles: Array<ArchiveCandle> = [];
		const read = async (name: string) => {
			const parsed = parseFile(name, await getVerified(name), interval);
			candles.push(
				...parsed.filter(({ openTime }) => interval === "1d" || isInFillWindow(openTime)),
			);
		};
		for (const { name } of await listFiles("monthly", symbol, interval, range)) {
			await read(name);
		}
		const known = new Set(candles.map(({ openTime }) => utcDay(openTime)));
		for (const { name, period } of await listFiles("daily", symbol, interval, range)) {
			if (!known.has(period)) {
				await read(name);
			}
		}
		const used = candles.filter(({ openTime }) => {
			const day = utcDay(openTime);
			return day >= (range.firstDay ?? "") && day <= range.lastDay;
		});
		for (const { openTime, baseVolume, publishedBaseVolume } of used) {
			if (publishedBaseVolume !== undefined) {
				restoredVolumes.push({
					symbol,
					interval,
					openTime: new Date(openTime).toISOString(),
					published: publishedBaseVolume,
					restored: baseVolume,
				});
			}
		}
		return used;
	};

	await rm(output, { force: true });
	const directories = [...(await list("monthly/klines/")), ...(await list("daily/klines/"))];
	const symbols = [...new Set(directories.map((name) => path.basename(name)))]
		.filter((symbol) => USDT_PAIR.test(symbol))
		.toSorted();
	let finished = 0;
	const recorded = await mapInParallel(symbols, PARALLEL_DOWNLOADS, async (symbol) => {
		const candles = await readCandles(symbol, "1d", { lastDay });
		finished += 1;
		options.onProgress?.(finished, symbols.length, "1d");
		return toInstruments(symbol, candles, options.reusedTickers.get(symbol)).map((instrument) => ({
			symbol,
			instrument,
		}));
	});
	throwProblems();
	const daily = recorded.flat();
	const ranges = findFillRanges(
		daily.map(({ instrument }) => instrument),
		{ firstDay, lastDay },
	);
	const needed = daily.flatMap(({ symbol, instrument }) => {
		const range = ranges.get(instrument.id);
		if (!range) {
			return [];
		}
		const lastCandle = utcDay(instrument.candles.at(-1)?.[0] ?? instrument.listedAt);
		const lastFillDay = lastCandle < range.lastDay ? lastCandle : range.lastDay;
		return [{ symbol, instrument, range: { firstDay: range.firstDay, lastDay: lastFillDay } }];
	});
	let filled = 0;
	const fills = await mapInParallel(
		needed,
		PARALLEL_DOWNLOADS,
		async ({ symbol, instrument, range }) => {
			const candles = await readCandles(symbol, "5m", range);
			filled += 1;
			options.onProgress?.(filled, needed.length, "5m");
			return [instrument.id, toFillVolumes(candles)] as const;
		},
	);
	throwProblems();
	const fillVolumes = new Map(fills);

	const dataset: Dataset = datasetSchema.parse({
		kind: "archive",
		source: `Binance public archive, daily spot candles of all USDT pairs up to ${lastDay}, and 5-minute candles from 00:05 to 00:35 UTC since ${firstDay} for coins that were ever selected`,
		instruments: daily.map(({ instrument }) => ({
			...instrument,
			fillVolumes: fillVolumes.get(instrument.id) ?? [],
		})),
	} satisfies Dataset);
	const endingOn = (time: number) =>
		dataset.instruments.flatMap(({ id, candles }) => (candles.at(-1)?.[0] === time ? [id] : []));
	const tradedOnLastDay = endingOn(Date.parse(lastDay)).length;
	if (tradedOnLastDay === 0) {
		throw new Error(`The archive has no candles for ${lastDay} yet`);
	}
	const text = JSON.stringify(dataset);
	await writeAtomically(output, text);
	return {
		sha256: sha256(text),
		firstDay,
		lastDay,
		pairs: symbols.length,
		instruments: dataset.instruments.length,
		tradedOnLastDay,
		endedOneDayEarly: endingOn(Date.parse(lastDay) - DAY_MS),
		fillInstruments: [...ranges.keys()],
		fillGaps: findFillGaps(dataset.instruments, ranges),
		restoredVolumes: restoredVolumes.toSorted((left, right) => {
			const [a, b] = [left, right].map((item) => item.symbol + item.interval + item.openTime);
			return (a ?? "") < (b ?? "") ? -1 : 1;
		}),
		extremeMoves: findExtremeMoves(dataset.instruments),
	};
}

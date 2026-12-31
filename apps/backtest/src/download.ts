import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DAY_MS, utcDay } from "@crypto-bot-edge/core";
import { toInstruments } from "./archive-dataset.ts";
import { fetchArchiveFile, listArchive, parseDailyCandles, readZippedText } from "./archive.ts";
import type { ArchiveCandle } from "./archive.ts";
import { datasetSchema } from "./dataset.ts";
import type { Dataset } from "./dataset.ts";

const PARALLEL_PAIRS = 8;
const USDT_PAIR = /^[\p{L}\p{N}]+USDT$/u;

export interface DownloadOptions {
	/** Holds the verified archive files, so that an interrupted download can resume. */
	cacheDirectory: string;
	/** File that receives the dataset. */
	output: string;
	/** Last UTC day in the dataset, as `YYYY-MM-DD`. */
	lastDay: string;
	/** UTC day on which a symbol started trading a different asset, by symbol. */
	reusedTickers: ReadonlyMap<string, string>;
	request?: typeof fetch;
	retryDelayMs?: number;
	onProgress?: (finishedPairs: number, pairs: number) => void;
}

export interface DownloadSummary {
	/** Hash of the dataset file. */
	sha256: string;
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
 * and writes them as one dataset. An older dataset is removed first, and any failure throws before
 * the new one is written.
 */
export async function downloadDataset(options: DownloadOptions): Promise<DownloadSummary> {
	const { cacheDirectory, output, lastDay, reusedTickers, request, retryDelayMs } = options;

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

	const listFiles = async (kind: "monthly" | "daily", symbol: string) => {
		const directory = `${kind}/klines/${symbol}/1d/`;
		return (await list(directory)).flatMap((name) => {
			const period = /-1d-(\d{4}-\d{2}(?:-\d{2})?)\.zip$/u.exec(name)?.[1];
			return period !== undefined && period <= lastDay ? [{ name, period }] : [];
		});
	};

	const readCandles = async (symbol: string): Promise<Array<ArchiveCandle>> => {
		const candles: Array<ArchiveCandle> = [];
		const read = async (name: string) => {
			candles.push(...parseDailyCandles(readZippedText(await getVerified(name))));
		};
		for (const { name } of await listFiles("monthly", symbol)) {
			await read(name);
		}
		const known = new Set(candles.map(({ openTime }) => utcDay(openTime)));
		for (const { name, period } of await listFiles("daily", symbol)) {
			if (!known.has(period)) {
				await read(name);
			}
		}
		return candles.filter(({ openTime }) => utcDay(openTime) <= lastDay);
	};

	await rm(output, { force: true });
	const directories = [...(await list("monthly/klines/")), ...(await list("daily/klines/"))];
	const symbols = [...new Set(directories.map((name) => path.basename(name)))]
		.filter((symbol) => USDT_PAIR.test(symbol))
		.toSorted();
	let finished = 0;
	const instruments = await mapInParallel(symbols, PARALLEL_PAIRS, async (symbol) => {
		const result = toInstruments(symbol, await readCandles(symbol), reusedTickers.get(symbol));
		finished += 1;
		options.onProgress?.(finished, symbols.length);
		return result;
	});

	const dataset: Dataset = datasetSchema.parse({
		kind: "archive",
		source: `Binance public archive, daily spot candles of all USDT pairs up to ${lastDay}`,
		instruments: instruments.flat(),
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
		lastDay,
		pairs: symbols.length,
		instruments: dataset.instruments.length,
		tradedOnLastDay,
		endedOneDayEarly: endingOn(Date.parse(lastDay) - DAY_MS),
	};
}

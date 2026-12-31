import { setTimeout as sleep } from "node:timers/promises";
import { crc32, inflateRawSync } from "node:zlib";
import { DAY_MS } from "@crypto-bot-edge/core";
import { FILL_CANDLE_MS } from "@crypto-bot-edge/exchanges";

const BASE_URL = "https://data.binance.vision/data/spot";
/** The storage bucket behind the archive, which can list its files. */
const LIST_URL = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision";
const LIST_ROOT = "data/spot/";
const MAX_ATTEMPTS = 5;
const TIMEOUT_MS = 30_000;
const END_OF_DIRECTORY = 0x06_05_4b_50;
const DIRECTORY_ENTRY = 0x02_01_4b_50;
const END_OF_DIRECTORY_LENGTH = 22;
/** Archive times above this are in microseconds: as milliseconds they would be after the year 5000. */
const MICROSECOND_THRESHOLD = 1e14;

/** Candle lengths in ms, by their name in the archive. */
const INTERVALS = { "1d": DAY_MS, "5m": FILL_CANDLE_MS } as const;
export type ArchiveInterval = keyof typeof INTERVALS;

export interface TradingDay {
	/** UTC epoch ms, always 00:00 UTC. */
	openTime: number;
	trades: number;
}

/** One row of the archive. Prices and volumes keep the decimals of the file. */
export interface ArchiveCandle {
	/** UTC epoch ms, inclusive. */
	openTime: number;
	trades: number;
	/** Prices are in the quote asset. */
	open: string;
	high: string;
	low: string;
	close: string;
	/** Traded amount, in the base asset. */
	baseVolume: string;
	/** Traded value, in the quote asset. */
	quoteVolume: string;
}

/** Returns the text of the only file in a zip archive. Throws when the archive is damaged. */
export function readZippedText(bytes: Uint8Array): string {
	const buffer = Buffer.from(bytes);
	const end = buffer.length - END_OF_DIRECTORY_LENGTH;
	if (
		end < 0 ||
		buffer.readUInt32LE(end) !== END_OF_DIRECTORY ||
		buffer.readUInt16LE(end + 10) !== 1
	) {
		throw new Error("Expected a zip archive with one file");
	}
	const entry = buffer.readUInt32LE(end + 16);
	if (buffer.readUInt32LE(entry) !== DIRECTORY_ENTRY) {
		throw new Error("Damaged zip directory");
	}
	const method = buffer.readUInt16LE(entry + 10);
	const checksum = buffer.readUInt32LE(entry + 16);
	const length = buffer.readUInt32LE(entry + 20);
	const header = buffer.readUInt32LE(entry + 42);
	const start = header + 30 + buffer.readUInt16LE(header + 26) + buffer.readUInt16LE(header + 28);
	const data = buffer.subarray(start, start + length);
	if (method !== 0 && method !== 8) {
		throw new Error(`Unsupported zip method ${method}`);
	}
	const content = method === 8 ? inflateRawSync(data) : data;
	if (crc32(content) !== checksum) {
		throw new Error("Damaged zip content");
	}
	return content.toString("utf8");
}

/** Reads a candle file of the archive. Throws when a candle does not open on its interval. */
export function parseCandles(csv: string, interval: ArchiveInterval): Array<ArchiveCandle> {
	return csv
		.split("\n")
		.filter((line) => /^\d/u.test(line))
		.map((line) => {
			const [time, open = "", high = "", low = "", close = "", baseVolume = "", , ...rest] =
				line.split(",");
			const [quoteVolume = "", tradeCount] = rest;
			const openTime = Number(time) > MICROSECOND_THRESHOLD ? Number(time) / 1000 : Number(time);
			const trades = Number(tradeCount);
			const isDecimal = [open, high, low, close, baseVolume, quoteVolume].every((value) =>
				/^\d+(\.\d+)?$/u.test(value),
			);
			if (openTime % INTERVALS[interval] !== 0 || !Number.isInteger(trades) || !isDecimal) {
				throw new Error(`Unexpected ${interval} candle: ${line}`);
			}
			return { openTime, open, high, low, close, baseVolume, quoteVolume, trades };
		});
}

/**
 * Downloads one address. Returns null only for "not found".
 * Timeouts, rate limits and server errors are retried, and then thrown like any other refusal.
 */
async function fetchBytes(
	url: string,
	request: typeof fetch,
	retryDelayMs: number,
): Promise<Uint8Array | null> {
	for (let attempt = 1; ; attempt++) {
		const response = await request(url, {
			signal: AbortSignal.timeout(TIMEOUT_MS),
		})
			.then(async (result) => ({
				status: result.status,
				body: result.ok ? new Uint8Array(await result.arrayBuffer()) : null,
			}))
			.catch((error: unknown) => ({ status: null, body: null, error: String(error) }));
		if (response.body) {
			return response.body;
		}
		if (response.status === 404) {
			return null;
		}
		const isRetryable =
			response.status === null || response.status === 429 || response.status >= 500;
		if (!isRetryable || attempt === MAX_ATTEMPTS) {
			const cause = "error" in response ? response.error : `status ${response.status}`;
			throw new Error(`Download of ${url} failed: ${cause}`);
		}
		await sleep(2 ** attempt * retryDelayMs * (0.5 + Math.random() / 2));
	}
}

/** Downloads one file of the public archive, or returns null when it does not exist. */
export async function fetchArchiveFile(
	path: string,
	request: typeof fetch = fetch,
	retryDelayMs = 1000,
): Promise<Uint8Array | null> {
	return fetchBytes(`${BASE_URL}/${encodeURI(path)}`, request, retryDelayMs);
}

/** Lists the files and directories directly inside an archive directory, which ends in a slash. */
export async function listArchive(
	directory: string,
	request: typeof fetch = fetch,
	retryDelayMs = 1000,
): Promise<Array<string>> {
	const paths: Array<string> = [];
	for (let marker = ""; ;) {
		const query = new URLSearchParams({ delimiter: "/", prefix: LIST_ROOT + directory, marker });
		const bytes = await fetchBytes(`${LIST_URL}?${query.toString()}`, request, retryDelayMs);
		const page = new TextDecoder().decode(bytes ?? undefined);
		const isTruncated = /<IsTruncated>(true|false)<\/IsTruncated>/u.exec(page)?.[1];
		const next = /<NextMarker>([^<]+)<\/NextMarker>/u.exec(page)?.[1] ?? "";
		if (isTruncated === undefined || (isTruncated === "true" && next <= marker)) {
			throw new Error(`Unexpected listing of ${directory}`);
		}
		const names = page.matchAll(/<(?:Key|CommonPrefixes><Prefix)>([^<]+)</gu);
		paths.push(...Array.from(names, ([, name = ""]) => name.slice(LIST_ROOT.length)));
		if (isTruncated === "false") {
			return paths;
		}
		marker = next;
	}
}

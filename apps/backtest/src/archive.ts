import { setTimeout as sleep } from "node:timers/promises";
import { crc32, inflateRawSync } from "node:zlib";
import { DAY_MS } from "@crypto-bot-edge/core";

const BASE_URL = "https://data.binance.vision/data/spot";
const MAX_ATTEMPTS = 5;
const TIMEOUT_MS = 30_000;
const END_OF_DIRECTORY = 0x06_05_4b_50;
const DIRECTORY_ENTRY = 0x02_01_4b_50;
const END_OF_DIRECTORY_LENGTH = 22;
/** Archive times above this are in microseconds: as milliseconds they would be after the year 5000. */
const MICROSECOND_THRESHOLD = 1e14;

export interface TradingDay {
	/** UTC epoch ms, always 00:00 UTC. */
	openTime: number;
	trades: number;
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

/** Reads the open time and the number of trades from a daily candle file of the archive. */
export function parseTradingDays(csv: string): Array<TradingDay> {
	return csv
		.split("\n")
		.filter((line) => /^\d/u.test(line))
		.map((line) => {
			const columns = line.split(",");
			const time = Number(columns[0]);
			const openTime = time > MICROSECOND_THRESHOLD ? time / 1000 : time;
			const trades = Number(columns[8]);
			if (openTime % DAY_MS !== 0 || !Number.isInteger(trades)) {
				throw new Error(`Unexpected daily candle: ${line}`);
			}
			return { openTime, trades };
		});
}

/**
 * Downloads one file of the public archive. Returns null only for "not found".
 * Timeouts, rate limits and server errors are retried, and then thrown like any other refusal.
 */
export async function fetchArchiveFile(
	path: string,
	request: typeof fetch = fetch,
	retryDelayMs = 1000,
): Promise<Uint8Array | null> {
	for (let attempt = 1; ; attempt++) {
		const response = await request(`${BASE_URL}/${path}`, {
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
			throw new Error(`Download of ${path} failed: ${cause}`);
		}
		await sleep(2 ** attempt * retryDelayMs * (0.5 + Math.random() / 2));
	}
}

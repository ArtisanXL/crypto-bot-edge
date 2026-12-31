import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { DAY_MS, utcDay } from "@crypto-bot-edge/core";

const LIST_PAGE_SIZE = 2;

/** An uncompressed zip archive with one file, as small as the format allows. */
export function zip(text: string): Uint8Array {
	const content = Buffer.from(text);
	const local = Buffer.alloc(30);
	local.writeUInt32LE(0x04_03_4b_50, 0);
	const entry = Buffer.alloc(46);
	entry.writeUInt32LE(0x02_01_4b_50, 0);
	entry.writeUInt32LE(crc32(content), 16);
	entry.writeUInt32LE(content.length, 20);
	entry.writeUInt32LE(content.length, 24);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06_05_4b_50, 0);
	end.writeUInt16LE(1, 10);
	end.writeUInt32LE(entry.length, 12);
	end.writeUInt32LE(local.length + content.length, 16);
	return Buffer.concat([local, content, entry, end]);
}

/** Rows of consecutive UTC days, in the column order of the archive. */
export function candleRows(firstDay: string, days: number, trades = 9): string {
	return Array.from({ length: days }, (_, index) => {
		const time = Date.parse(firstDay) + index * DAY_MS;
		return `${time},1.50000000,2.00000000,1.25000000,1.75000000,40.50000000,${time + DAY_MS - 1},70.25000000,${trades},20.0,35.0,0\n`;
	}).join("");
}

export function monthlyPath(symbol: string, month: string): string {
	return `monthly/klines/${symbol}/1d/${symbol}-1d-${month}.zip`;
}

export function dailyPath(symbol: string, day: string): string {
	return `daily/klines/${symbol}/1d/${symbol}-1d-${day}.zip`;
}

/** Daily files for consecutive UTC days, with one candle each. */
export function dailyFiles(
	symbol: string,
	firstDay: string,
	days: number,
): Array<[string, Uint8Array]> {
	return Array.from({ length: days }, (_, index) => {
		const day = utcDay(Date.parse(firstDay) + index * DAY_MS);
		return [dailyPath(symbol, day), zip(candleRows(day, 1))];
	});
}

function listing(paths: ReadonlyArray<string>, url: URL): string {
	const prefix = url.searchParams.get("prefix") ?? "";
	const marker = url.searchParams.get("marker") ?? "";
	const names = paths.flatMap((path) => {
		const key = `data/spot/${path}`;
		const end = key.indexOf("/", prefix.length);
		return key.startsWith(prefix) ? [end === -1 ? key : key.slice(0, end + 1)] : [];
	});
	const rest = [...new Set(names)].toSorted().filter((name) => name > marker);
	const page = rest.slice(0, LIST_PAGE_SIZE);
	const isTruncated = rest.length > page.length;
	const items = page.map((name) =>
		name.endsWith("/")
			? `<CommonPrefixes><Prefix>${name}</Prefix></CommonPrefixes>`
			: `<Contents><Key>${name}</Key><Size>1</Size></Contents>`,
	);
	const next = isTruncated ? `<NextMarker>${page.at(-1)}</NextMarker>` : "";
	return `<ListBucketResult><Prefix>${prefix}</Prefix>${next}<IsTruncated>${isTruncated}</IsTruncated>${items.join("")}</ListBucketResult>`;
}

export interface ArchiveServer {
	request: typeof fetch;
	/** Paths of the files requested so far, without listings. */
	requested: Array<string>;
}

/** Serves files the way the public archive does. `replies` replaces the answer for a path. */
export function archiveServer(
	entries: ReadonlyArray<readonly [string, Uint8Array]>,
	replies: Readonly<Record<string, () => Response>> = {},
): ArchiveServer {
	const files = new Map<string, Uint8Array>();
	for (const [path, content] of entries) {
		const hash = createHash("sha256").update(content).digest("hex");
		files.set(path, content);
		files.set(`${path}.CHECKSUM`, Buffer.from(`${hash}  ${path.split("/").at(-1)}\n`));
	}
	const requested: Array<string> = [];
	return {
		requested,
		request: async (input) => {
			const url = new URL(typeof input === "object" && "url" in input ? input.url : input);
			if (url.searchParams.has("prefix")) {
				return new Response(listing([...files.keys()], url));
			}
			const path = decodeURIComponent(url.pathname).replace("/data/spot/", "");
			requested.push(path);
			const reply = replies[path];
			const file = files.get(path);
			return reply?.() ?? new Response(file && Buffer.from(file), { status: file ? 200 : 404 });
		},
	};
}

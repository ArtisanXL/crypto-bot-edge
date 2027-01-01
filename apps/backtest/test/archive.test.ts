import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vite-plus/test";
import { checkPair, findMissingPairs } from "../src/archive-coverage.ts";
import { fetchArchiveFile, parseCandles, readZippedText } from "../src/archive.ts";

const pair = {
	symbol: "ABCUSDT",
	lastTradingDay: "2022-05-13",
	announcement: "https://www.binance.com/en/support/announcement/example",
	tickerReusedOn: "2022-05-31",
};

function fixture(month: string): Uint8Array {
	return readFileSync(new URL(`fixtures/ABCUSDT-1d-${month}.zip`, import.meta.url));
}

const files = new Map([
	["monthly/klines/ABCUSDT/1d/ABCUSDT-1d-2022-04.zip", fixture("2022-04")],
	["monthly/klines/ABCUSDT/1d/ABCUSDT-1d-2022-05.zip", fixture("2022-05")],
]);
const getFile = async (path: string) => files.get(path) ?? null;

const row = (time: string) => `${time},1,1,1,1,1,0,1,7,1,1,0\n`;

const overflowedRow = (baseVolume: string, quoteVolume: string) =>
	`1548892800000,0.00040000,0.00060000,0.00031990,0.00047640,${baseVolume},1548979199999,${quoteVolume},81569,1,1,0\n`;

const respond = (...statuses: Array<number>) => {
	const request = vi.fn<typeof fetch>();
	for (const status of statuses) {
		request.mockResolvedValueOnce(new Response("ok", { status }));
	}
	return request;
};

const check = async (lastTradingDay: string) =>
	checkPair({ ...pair, lastTradingDay }, "2022-04-01", getFile);

const failing = async () => {
	throw new Error("status 403");
};

const instrument = (id: string, ...days: ReadonlyArray<string>) => ({
	id,
	listedAt: 1,
	tickSize: "1",
	lotSize: "1",
	candles: days.map((day): [number, number, number, number, number, number, number] => [
		Date.parse(day),
		1,
		1,
		1,
		1,
		1,
		1,
	]),
	fillVolumes: [],
});

describe("archive files", () => {
	it("refuses a damaged file", () => {
		const damaged = Uint8Array.from(fixture("2022-04"));
		damaged[60] = (damaged[60] ?? 0) ^ 0xff;
		expect(() => readZippedText(damaged)).toThrow();
		expect(() => readZippedText(new Uint8Array(3))).toThrow("one file");
	});

	it("reads microseconds and refuses a candle that does not open at midnight", () => {
		expect(parseCandles(row("1735689600000000"), "1d")).toMatchObject([
			{ openTime: 1_735_689_600_000, trades: 7 },
		]);
		expect(() => parseCandles(row("1735689600001"), "1d")).toThrow("Unexpected 1d candle");
	});

	it("restores a base volume that overflowed 64 bits, and keeps the published value", () => {
		const [once] = parseCandles(overflowedRow("-61596941261.09551616", "62154329.51276230"), "1d");
		expect(once).toMatchObject({
			baseVolume: "122870499476",
			publishedBaseVolume: "-61596941261.09551616",
		});
		const [beyond] = parseCandles(overflowedRow("15532559262.90448384", "100000000"), "1d");
		expect(beyond?.baseVolume).toBe("200000000000");
		const roundedAtHigh = overflowedRow("200000000000.00000000", "120000000.00000001");
		expect(parseCandles(roundedAtHigh, "1d")[0]?.baseVolume).toBe("200000000000.00000000");
		const [usual] = parseCandles(overflowedRow("200000000000.00000000", "100000000"), "1d");
		expect(usual?.baseVolume).toBe("200000000000.00000000");
		expect(usual).not.toHaveProperty("publishedBaseVolume");
	});

	it("reads an exact repetition of a row once and refuses two different rows for one time", () => {
		const first = row("1735689600000");
		const other = first.replace(",7,", ",8,");
		expect(parseCandles(first + row("1735776000000") + first, "1d")).toHaveLength(2);
		expect(() => parseCandles(first + other, "1d")).toThrow(/Unexpected 1d candle: .*,8,/u);
	});

	it("refuses negative volumes that no single overflow explains, and names every bad row", () => {
		const bad = [
			"1548892800000,1,1,1,1,-5,0,1,7,1,1,0",
			"1548979200000,1,1,1,1,1,0,-1,7,1,1,0",
			"1549065600000,0.0001,0.0009,0.0001,0.0002,-61596941261.09551616,0,90000000,7,1,1,0",
		];
		const error = /-5,0,1,[^]*1,0,-1,[^]*90000000/u;
		expect(() => parseCandles(bad.join("\n"), "1d")).toThrow(error);
	});
});

describe("archive downloads", () => {
	it("treats only 404 as missing", async () => {
		expect(await fetchArchiveFile("file", respond(404), 0)).toBeNull();
		await expect(fetchArchiveFile("file", respond(403), 0)).rejects.toThrow("status 403");
	});

	it("retries server errors, then gives up", async () => {
		const request = respond(500, 429, 200);
		expect(await fetchArchiveFile("file", request, 0)).toHaveLength(2);
		expect(request).toHaveBeenCalledTimes(3);
		const broken = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
		await expect(fetchArchiveFile("file", broken, 0)).rejects.toThrow("offline");
		expect(broken).toHaveBeenCalledTimes(5);
	});
});

describe("coverage of a delisted pair", () => {
	it("ignores days without trades and a later asset with the same ticker", async () => {
		expect(await checkPair(pair, "2022-04-01", getFile)).toEqual({
			symbol: "ABCUSDT",
			status: "present",
			registeredLastDay: "2022-05-13",
			firstDay: "2022-04-01",
			lastDay: "2022-05-13",
			gaps: [{ firstMissingDay: "2022-04-10", days: 2 }],
			error: null,
		});
	});

	it("accepts one missing day at the end, but not two", async () => {
		expect(await check("2022-05-14")).toMatchObject({ status: "present" });
		expect(await check("2022-05-15")).toMatchObject({ status: "ends-early" });
	});

	it("falls back to daily files for the last month", async () => {
		const requested: Array<string> = [];
		await checkPair(pair, "2022-05-01", async (path) => {
			requested.push(path);
			return null;
		});
		expect(requested).toHaveLength(32);
		expect(requested.at(-1)).toBe("daily/klines/ABCUSDT/1d/ABCUSDT-1d-2022-05-31.zip");
	});

	it("reports a pair without files as absent and a failed download as an error", async () => {
		expect(await checkPair(pair, "2022-04-01", async () => null)).toMatchObject({
			status: "absent",
		});
		expect(await checkPair(pair, "2022-04-01", failing)).toMatchObject({
			status: "error",
			error: "Error: status 403",
		});
	});
});

describe("registered delisted pairs in a dataset", () => {
	it.each([
		["present on the last trading day", [instrument("ABC-USDT", "2022-05-13")], []],
		["present until one day before it", [instrument("ABC-USDT", "2022-05-12")], []],
		["ending two days before it", [instrument("ABC-USDT", "2022-05-11")], ["ABCUSDT"]],
		["absent", [instrument("XABC-USDT", "2022-05-13")], ["ABCUSDT"]],
		[
			"there only as the asset that reused the ticker",
			[instrument("ABC-USDT", "2022-05-31")],
			["ABCUSDT"],
		],
		[
			"split by a gap, with the last part in time",
			[instrument("ABC-USDT", "2022-03-01"), instrument("ABC-USDT:2022-05-01", "2022-05-13")],
			[],
		],
	])("are found when %s", (_name, instruments, missing) => {
		expect(findMissingPairs({ instruments }, [pair])).toEqual(missing);
	});
});

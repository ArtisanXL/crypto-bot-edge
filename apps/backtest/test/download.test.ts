import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DAY_MS } from "@crypto-bot-edge/core";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { datasetSchema } from "../src/dataset.ts";
import { downloadDataset } from "../src/download.ts";
import {
	archiveServer,
	candleRow,
	candleRows,
	dailyFiles,
	dailyPath,
	monthlyPath,
	zip,
} from "./archive-server.ts";
import type { ArchiveServer } from "./archive-server.ts";

const luna = readFileSync(new URL("fixtures/LUNAUSDT-1d-2022-05.zip", import.meta.url));
const january = monthlyPath("ABCUSDT", "2025-01");

let directory = "";
beforeEach(() => {
	directory = mkdtempSync(path.join(tmpdir(), "candles-"));
});
afterEach(() => {
	rmSync(directory, { recursive: true });
});

const row = (time: string) => zip(`${time},1,1,1,1,1,0,1,7,1,1,0\n`);
const wrong = () => new Response(`${"0".repeat(64)}  ABCUSDT-1d-2025-01.zip\n`);
const missing = () => new Response(null, { status: 404 });

const output = () => path.join(directory, "dataset.json");

const download = async (
	server: ArchiveServer,
	lastDay: string,
	reusedTickers: ReadonlyMap<string, string> = new Map(),
	firstDay = `${lastDay.slice(0, 7)}-01`,
) =>
	downloadDataset({
		cacheDirectory: path.join(directory, "cache"),
		output: output(),
		firstDay,
		lastDay,
		reusedTickers,
		request: server.request,
		retryDelayMs: 0,
	});

const readInstruments = () =>
	datasetSchema.parse(JSON.parse(readFileSync(output(), "utf8"))).instruments;

const openTimes = () =>
	readInstruments().map(({ candles }) => candles.map(([openTime]) => openTime));

/** One pair that trades for three days, misses some days and then trades for two more. */
const pairWithGap = (missingDays: number) => {
	const back = Date.parse("2025-01-04") + missingDays * DAY_MS;
	const rows = candleRows("2025-01-01", 3) + candleRows(new Date(back).toISOString(), 2);
	return archiveServer([[january, zip(rows)]]);
};

describe("a dataset from the archive", () => {
	it("splits a recorded pair whose ticker was reused, with its real steps and volumes", async () => {
		await download(
			archiveServer([[monthlyPath("LUNAUSDT", "2022-05"), luna]]),
			"2022-05-31",
			new Map([["LUNAUSDT", "2022-05-31"]]),
		);
		const [old, reused] = readInstruments();
		expect(old).toMatchObject({
			id: "LUNA-USDT",
			listedAt: Date.parse("2022-05-01"),
			tickSize: "0.00001",
			lotSize: "0.001",
			fillVolumes: [],
		});
		expect(old?.candles).toHaveLength(13);
		expect(old?.candles[0]).toEqual([
			1_651_363_200_000, 78.1, 82.67, 76.49, 82.23, 3_189_986.38, 255_767_228.7103,
		]);
		expect(reused).toMatchObject({
			id: "LUNA-USDT:2022-05-31",
			listedAt: Date.parse("2022-05-31"),
		});
		expect(reused?.candles).toHaveLength(1);
	});

	it("keeps one instrument over seven missing days without inventing candles", async () => {
		await download(pairWithGap(7), "2025-01-12");
		expect(openTimes()).toEqual([
			["2025-01-01", "2025-01-02", "2025-01-03", "2025-01-11", "2025-01-12"].map(Date.parse),
		]);
	});

	it("starts a new instrument after eight missing days", async () => {
		await download(pairWithGap(8), "2025-01-13");
		expect(readInstruments()).toMatchObject([
			{ id: "ABC-USDT", listedAt: Date.parse("2025-01-01") },
			{ id: "ABC-USDT:2025-01-12", listedAt: Date.parse("2025-01-12") },
		]);
	});

	it("starts a new instrument at a reused ticker, even without a long gap", async () => {
		await download(pairWithGap(2), "2025-01-07", new Map([["ABCUSDT", "2025-01-05"]]));
		expect(readInstruments().map(({ id }) => id)).toEqual(["ABC-USDT", "ABC-USDT:2025-01-06"]);
	});

	it("treats days without trades as missing", async () => {
		const rows =
			candleRows("2025-01-01", 1) +
			candleRows("2025-01-02", 8, { trades: 0 }) +
			candleRows("2025-01-10", 1);
		await download(archiveServer([[january, zip(rows)]]), "2025-01-10");
		expect(openTimes()).toEqual([[Date.parse("2025-01-01")], [Date.parse("2025-01-10")]]);
	});

	it("adds daily files for days outside the monthly files and stops at the last day", async () => {
		const server = archiveServer([
			[january, zip(candleRows("2025-01-30", 2))],
			...dailyFiles("ABCUSDT", "2025-01-31", 4),
			[monthlyPath("ABCBTC", "2025-01"), zip(candleRows("2025-01-01", 31))],
		]);
		const summary = await download(server, "2025-02-02");
		expect(openTimes()).toEqual([
			["2025-01-30", "2025-01-31", "2025-02-01", "2025-02-02"].map(Date.parse),
		]);
		expect(summary).toMatchObject({ pairs: 1, instruments: 1, tradedOnLastDay: 1 });
		expect(server.requested).not.toContain(dailyPath("ABCUSDT", "2025-01-31"));
	});

	it("reads microseconds and refuses a candle that does not open at midnight", async () => {
		await download(archiveServer([[january, row("1735689600000000")]]), "2025-01-01");
		expect(openTimes()).toEqual([[1_735_689_600_000]]);
		rmSync(directory, { recursive: true });
		await expect(
			download(archiveServer([[january, row("1735693200000000")]]), "2025-01-01"),
		).rejects.toThrow("Unexpected 1d candle");
		expect(existsSync(output())).toBe(false);
	});
});

const LIQUID = { quoteVolume: "2000001.5" };
const FIVE_MINUTES = 300_000;

/** 5-minute rows from 00:00 to 00:35 UTC, each with its own base volume from 1 to 8. */
const fillRows = (day: string, trades = 9) =>
	Array.from({ length: 8 }, (_, index) =>
		candleRow(Date.parse(day) + index * FIVE_MINUTES, {
			length: FIVE_MINUTES,
			baseVolume: `${index + 1}.50000000`,
			quoteVolume: "30.25000000",
			trades,
		}),
	).join("");

/** The rows of `fillRows` that open from 00:05 to 00:30 UTC. */
const fillVolumes = (day: string) =>
	["2.50000000", "3.50000000", "4.50000000", "5.50000000", "6.50000000", "7.50000000"].map(
		(baseVolume, index) => [
			Date.parse(day) + (index + 1) * FIVE_MINUTES,
			baseVolume,
			"30.25000000",
		],
	);

const daily = (symbol: string, rows: string) =>
	[monthlyPath(symbol, "2024-01"), zip(rows)] as const;
const fillsOf = (symbol: string, ...days: Array<string>) =>
	[monthlyPath(symbol, "2025-01", "5m"), zip(days.map((day) => fillRows(day)).join(""))] as const;

const downloadPeriod = async (server: ArchiveServer, firstDay: string, lastDay: string) =>
	download(server, lastDay, new Map(), firstDay);

const hashOf = async (...days: Array<string>) => {
	rmSync(directory, { recursive: true, force: true });
	const server = archiveServer([
		daily("BTCUSDT", candleRows("2024-01-01", 367)),
		fillsOf("BTCUSDT", ...days),
	]);
	return (await download(server, "2025-01-01")).sha256;
};

const movesOf = async (...closes: Array<string>) => {
	const rows = closes.map((close, index) =>
		candleRow(Date.parse("2025-01-01") + index * DAY_MS, { close }),
	);
	const server = archiveServer([[january, zip(rows.join(""))]]);
	return (await download(server, `2025-01-0${closes.length}`)).extremeMoves;
};

describe("candles of the fill window", () => {
	it("are kept for Bitcoin and every coin that was selected in any month", async () => {
		const days = ["2025-01-30", "2025-01-31"];
		const symbols = ["BTCUSDT", "FIRSTUSDT", "LATERUSDT", "SMALLUSDT", "USDCUSDT"];
		const server = archiveServer([
			daily("BTCUSDT", candleRows("2024-01-01", 398)),
			daily("FIRSTUSDT", candleRows("2024-01-01", 366, LIQUID) + candleRows("2025-01-01", 32)),
			daily("LATERUSDT", candleRows("2024-01-20", 379, LIQUID)),
			daily("SMALLUSDT", candleRows("2024-01-01", 398, { quoteVolume: "2000000" })),
			daily("USDCUSDT", candleRows("2024-01-01", 398, LIQUID)),
			...symbols.flatMap((symbol) => [
				[monthlyPath(symbol, "2024-12", "5m"), zip(fillRows("2024-12-31"))] as const,
				fillsOf(symbol, ...days),
				[dailyPath(symbol, "2025-01-31", "5m"), zip(fillRows("2025-01-31"))] as const,
				[dailyPath(symbol, "2025-02-01", "5m"), zip(fillRows("2025-02-01"))] as const,
				[dailyPath(symbol, "2025-02-02", "5m"), zip(fillRows("2025-02-02"))] as const,
			]),
		]);
		const summary = await downloadPeriod(server, "2025-01-30", "2025-02-01");

		const selected = ["BTC-USDT", "FIRST-USDT", "LATER-USDT"];
		expect(summary.fillInstruments).toEqual(selected);
		expect(summary.fillGaps).toEqual([]);
		const expected = [...days, "2025-02-01"].flatMap(fillVolumes);
		for (const { id, fillVolumes: kept } of readInstruments()) {
			expect(kept).toEqual(selected.includes(id) ? expected : []);
		}
		const files = server.requested.filter((file) => file.includes("/5m/"));
		expect(files.filter((file) => /SMALL|USDC|2024-12|2025-01-31|2025-02-02/u.test(file))).toEqual(
			[],
		);
	});

	it("are reported as gaps on days without trades in the window", async () => {
		const server = archiveServer([
			daily("BTCUSDT", candleRows("2024-01-01", 373)),
			[
				monthlyPath("BTCUSDT", "2025-01", "5m"),
				zip(
					fillRows("2025-01-02") +
						fillRows("2025-01-03", 0) +
						candleRow(Date.parse("2025-01-04T00:35:00Z"), { length: FIVE_MINUTES }) +
						fillRows("2025-01-05"),
				),
			],
		]);
		const { fillGaps } = await downloadPeriod(server, "2025-01-01", "2025-01-07");
		expect(fillGaps).toEqual([
			{ instrumentId: "BTC-USDT", firstMissingDay: "2025-01-01", days: 1 },
			{ instrumentId: "BTC-USDT", firstMissingDay: "2025-01-03", days: 2 },
			{ instrumentId: "BTC-USDT", firstMissingDay: "2025-01-06", days: 2 },
		]);
	});

	it("are reported as a gap when a coin is selected after its last trade or Bitcoin is absent", async () => {
		const server = archiveServer([
			daily("DEADUSDT", candleRows("2023-12-01", 390, LIQUID)),
			daily("OTHERUSDT", candleRows("2025-01-01", 2)),
		]);
		const summary = await downloadPeriod(server, "2025-01-01", "2025-01-02");
		expect(summary.fillGaps).toEqual([
			{ instrumentId: "BTC-USDT", firstMissingDay: "2025-01-01", days: 2 },
			{ instrumentId: "DEAD-USDT", firstMissingDay: "2025-01-01", days: 1 },
		]);
	});

	it("belong only to the instrument that traded then when a ticker was reused", async () => {
		const server = archiveServer([
			daily("LUNAUSDT", candleRows("2024-01-01", 370, LIQUID) + candleRows("2025-01-06", 2)),
			fillsOf("LUNAUSDT", "2025-01-04", "2025-01-06"),
		]);
		await download(server, "2025-01-07", new Map([["LUNAUSDT", "2025-01-06"]]));
		expect(readInstruments().map(({ fillVolumes: kept }) => kept)).toEqual([
			fillVolumes("2025-01-04"),
			[],
		]);
	});

	it("never come from the next asset when the old one is selected after its last trade", async () => {
		const server = archiveServer([
			daily("LUNAUSDT", candleRows("2024-01-01", 391, LIQUID) + candleRows("2025-01-28", 5)),
			fillsOf("LUNAUSDT", "2025-01-20", "2025-01-28", "2025-01-31"),
		]);
		const reused = new Map([["LUNAUSDT", "2025-01-28"]]);
		const summary = await download(server, "2025-02-01", reused, "2025-01-20");
		expect(readInstruments().map(({ fillVolumes: kept }) => kept)).toEqual([
			fillVolumes("2025-01-20"),
			[],
		]);
		expect(summary.fillGaps).toContainEqual({
			instrumentId: "LUNA-USDT",
			firstMissingDay: "2025-01-21",
			days: 12,
		});
	});

	it("give the same dataset hash for the same files and another one for other files", async () => {
		const first = await hashOf("2025-01-01");
		expect(await hashOf("2025-01-01")).toBe(first);
		expect(await hashOf("2025-01-02")).not.toBe(first);
	});

	it("must match their checksum, or no dataset is written", async () => {
		const server = archiveServer(
			[daily("BTCUSDT", candleRows("2024-01-01", 367)), fillsOf("BTCUSDT", "2025-01-01")],
			{ [`${monthlyPath("BTCUSDT", "2025-01", "5m")}.CHECKSUM`]: wrong },
		);
		await expect(download(server, "2025-01-01")).rejects.toThrow("checksum");
		expect(existsSync(output())).toBe(false);
	});
});

describe("the download summary", () => {
	it("holds facts about the data and no strategy result", async () => {
		const summary = await download(pairWithGap(1), "2025-01-06");
		expect(Object.keys(summary).toSorted()).toEqual([
			"endedOneDayEarly",
			"extremeMoves",
			"fillGaps",
			"fillInstruments",
			"firstDay",
			"instruments",
			"lastDay",
			"pairs",
			"restoredVolumes",
			"sha256",
			"tradedOnLastDay",
		]);
	});
});

describe("volumes that overflowed in the archive", () => {
	const OVERFLOWED = { baseVolume: "-61596941261.09551616", quoteVolume: "200000000000" };

	it("are restored in the dataset and listed for review", async () => {
		const rows = candleRows("2025-01-01", 1, OVERFLOWED) + candleRows("2025-01-02", 1);
		const { restoredVolumes } = await download(archiveServer([[january, zip(rows)]]), "2025-01-02");
		expect(restoredVolumes).toEqual([
			{
				symbol: "ABCUSDT",
				interval: "1d",
				openTime: "2025-01-01T00:00:00.000Z",
				published: "-61596941261.09551616",
				restored: "122870499476",
			},
		]);
		expect(readInstruments()[0]?.candles[0]?.[5]).toBe(122_870_499_476);
	});
});

describe("extreme daily moves", () => {
	it("lists a close that more than triples or falls by more than a factor of three", async () => {
		expect(await movesOf("1", "3.1", "1")).toEqual([
			{
				instrumentId: "ABC-USDT",
				fromDay: "2025-01-01",
				toDay: "2025-01-02",
				fromClose: 1,
				toClose: 3.1,
			},
			{
				instrumentId: "ABC-USDT",
				fromDay: "2025-01-02",
				toDay: "2025-01-03",
				fromClose: 3.1,
				toClose: 1,
			},
		]);
	});

	it("does not list smaller moves or a move of exactly three times", async () => {
		expect(await movesOf("1", "2.9", "1", "3", "1")).toEqual([]);
	});
});

describe("a download that fails", () => {
	it("refuses a period that ends before it starts", async () => {
		await expect(downloadPeriod(pairWithGap(1), "2025-01-07", "2025-01-06")).rejects.toThrow(
			"before it starts",
		);
	});

	it("writes no dataset when a checksum is wrong or missing", async () => {
		const files = [[january, zip(candleRows("2025-01-01", 31))]] as const;
		for (const reply of [wrong, missing]) {
			const server = archiveServer(files, { [`${january}.CHECKSUM`]: reply });
			await expect(download(server, "2025-01-31")).rejects.toThrow("checksum");
			expect(existsSync(output())).toBe(false);
		}
	});

	it("names the unexpected candles of every pair and writes no dataset", async () => {
		const bad = zip(candleRows("2025-01-01", 1, { quoteVolume: "-1" }));
		const server = archiveServer([
			[january, bad],
			[monthlyPath("XYZUSDT", "2025-01"), bad],
			...dailyFiles("ABCUSDT", "2025-01-01", 1),
		]);
		await expect(download(server, "2025-01-01")).rejects.toThrow(
			/ABCUSDT-1d-2025-01\.zip[^]*XYZUSDT-1d-2025-01\.zip/u,
		);
		expect(existsSync(output())).toBe(false);
	});

	it("writes no dataset when the archive does not reach the last day yet", async () => {
		await expect(download(pairWithGap(1), "2025-01-31")).rejects.toThrow("2025-01-31");
		expect(existsSync(output())).toBe(false);
	});

	it("removes an older dataset, so that it cannot pass for the new one", async () => {
		await download(pairWithGap(1), "2025-01-06");
		await expect(download(pairWithGap(1), "2025-01-31")).rejects.toThrow("2025-01-31");
		expect(existsSync(output())).toBe(false);
	});

	it("names the instruments that stop one day before the last day", async () => {
		const server = archiveServer([
			...dailyFiles("ABCUSDT", "2025-01-01", 3),
			...dailyFiles("LATEUSDT", "2025-01-01", 2),
			...dailyFiles("OLDUSDT", "2025-01-01", 1),
		]);
		expect(await download(server, "2025-01-03")).toMatchObject({
			instruments: 3,
			tradedOnLastDay: 1,
			endedOneDayEarly: ["LATE-USDT"],
		});
	});

	it("resumes without repeating finished files and gives the same dataset", async () => {
		const files = dailyFiles("ABCUSDT", "2025-01-01", 4);
		const broken = dailyPath("ABCUSDT", "2025-01-03");
		const interrupted = archiveServer(files, {
			[broken]: () => new Response(null, { status: 403 }),
		});
		await expect(download(interrupted, "2025-01-04")).rejects.toThrow("status 403");
		expect(existsSync(output())).toBe(false);

		const resumed = archiveServer(files);
		const { sha256 } = await download(resumed, "2025-01-04");
		expect(resumed.requested.filter((file) => file.endsWith(".zip"))).toEqual([
			broken,
			dailyPath("ABCUSDT", "2025-01-04"),
		]);

		rmSync(directory, { recursive: true });
		expect((await download(archiveServer(files), "2025-01-04")).sha256).toBe(sha256);
	});

	it("downloads a cached file again when it was cut short", async () => {
		const files = [[january, zip(candleRows("2025-01-01", 31))]] as const;
		await download(archiveServer(files), "2025-01-31");
		const cached = readdirSync(path.join(directory, "cache"), {
			recursive: true,
			encoding: "utf8",
		});
		const file = cached.find((name) => name.endsWith(".zip")) ?? "";
		writeFileSync(path.join(directory, "cache", file), "cut short");
		const server = archiveServer(files);
		await download(server, "2025-01-31");
		expect(server.requested).toContain(january);
		expect(openTimes()[0]).toHaveLength(31);
	});
});

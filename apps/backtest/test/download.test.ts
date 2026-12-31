import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DAY_MS } from "@crypto-bot-edge/core";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { datasetSchema } from "../src/dataset.ts";
import { downloadDataset } from "../src/download.ts";
import {
	archiveServer,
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
) =>
	downloadDataset({
		cacheDirectory: path.join(directory, "cache"),
		output: output(),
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
			candleRows("2025-01-01", 1) + candleRows("2025-01-02", 8, 0) + candleRows("2025-01-10", 1);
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
		).rejects.toThrow("Unexpected daily candle");
		expect(existsSync(output())).toBe(false);
	});
});

describe("a download that fails", () => {
	it("writes no dataset when a checksum is wrong or missing", async () => {
		const files = [[january, zip(candleRows("2025-01-01", 31))]] as const;
		for (const reply of [wrong, missing]) {
			const server = archiveServer(files, { [`${january}.CHECKSUM`]: reply });
			await expect(download(server, "2025-01-31")).rejects.toThrow("checksum");
			expect(existsSync(output())).toBe(false);
		}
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

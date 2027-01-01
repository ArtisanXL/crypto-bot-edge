import { DAY_MS, Decimal } from "@crypto-bot-edge/core";
import { describe, expect, it, vi } from "vite-plus/test";
import { OkxMarketData } from "../src/index.ts";
import instruments from "./fixtures/okx/instruments.json" with { type: "json" };
import tickers from "./fixtures/okx/tickers.json" with { type: "json" };
import type { OkxRequest } from "./okx-server.ts";
import {
	answerAfter,
	noAnswer,
	okxAnswer,
	okxError,
	runTimers,
	startOkxServer,
} from "./okx-server.ts";

const NOW = Date.UTC(2026, 11, 31, 0, 5);
const TODAY = Date.UTC(2026, 11, 31);
const YESTERDAY = TODAY - DAY_MS;
const MINUTE_MS = 60_000;
const CANDLES = "/market/history-candles";
const TICKERS = "/market/tickers";
const INSTRUMENTS = "/public/instruments";

const server = startOkxServer(NOW);

function createMarketData() {
	return new OkxMarketData({ clock: { now: () => Date.now() } });
}

function candleRow(openTime: number, confirm = "1"): Array<string> {
	return [String(openTime), "10.5", "12", "9.75", "11.25", "40.125", "450.5", "450.5", confirm];
}

function dailyRows(count: number, newest = YESTERDAY): Array<Array<string>> {
	return Array.from({ length: count }, (_, index) => candleRow(newest - index * DAY_MS));
}

/** Serves rows, newest first, the way OKX pages them. */
function pageOf(rows: ReadonlyArray<ReadonlyArray<string>>, { params }: OkxRequest) {
	return rows
		.filter(([openTime]) => Number(openTime) < Number(params["after"] ?? Infinity))
		.slice(0, Math.min(300, Number(params["limit"] ?? 100)));
}

function serveCandles(rows: ReadonlyArray<ReadonlyArray<string>>): void {
	server.replies.set(CANDLES, (request) => okxAnswer(pageOf(rows, request)));
}

const daily = {
	instrumentId: "BTC-USDT",
	interval: "1d",
	lastOpenTime: YESTERDAY,
	count: 720,
} as const;

function serveTickers(delayMs = 0): void {
	server.replies.set(TICKERS, async (request) =>
		answerAfter(delayMs, request, () => Response.json(tickers)),
	);
}

describe("candles from OKX", () => {
	it("reads a completed daily candle that opens at 00:00 UTC", async () => {
		serveCandles([candleRow(TODAY, "0"), ...dailyRows(5)]);

		const candles = await runTimers(createMarketData().getCandles({ ...daily, count: 1 }));

		expect(candles).toEqual([
			{
				openTime: YESTERDAY,
				open: 10.5,
				high: 12,
				low: 9.75,
				close: 11.25,
				volume: 40.125,
				baseVolume: "40.125",
				quoteVolume: "450.5",
			},
		]);
		expect(server.requests.map(({ params }) => params)).toEqual([
			{ instId: "BTC-USDT", bar: "1Dutc", after: String(TODAY), limit: "1" },
		]);
	});

	it("reads 720 candles over several pages without a gap or a duplicate", async () => {
		serveCandles(dailyRows(1000));

		const candles = await runTimers(createMarketData().getCandles(daily));

		expect(candles.map(({ openTime }) => openTime)).toEqual(
			Array.from({ length: 720 }, (_, index) => YESTERDAY - (719 - index) * DAY_MS),
		);
		expect(server.requests).toHaveLength(3);
	});

	it("returns fewer candles when OKX has no older ones", async () => {
		serveCandles(dailyRows(310));

		const candles = await runTimers(createMarketData().getCandles(daily));

		expect(candles).toHaveLength(310);
	});

	it("keeps a day without a candle as a gap", async () => {
		serveCandles(dailyRows(5).filter((_, index) => index !== 2));

		const candles = await runTimers(createMarketData().getCandles({ ...daily, count: 4 }));

		expect(candles.map(({ openTime }) => (YESTERDAY - openTime) / DAY_MS)).toEqual([4, 3, 1, 0]);
	});

	it("fails on an incomplete page", async () => {
		server.replies.set(CANDLES, (request, index) => {
			const page = pageOf(dailyRows(1000), request);
			return okxAnswer(index === 1 ? page.slice(0, -1) : page);
		});

		await expect(runTimers(createMarketData().getCandles(daily))).rejects.toThrow(
			"Incomplete page of candles for BTC-USDT",
		);
	});

	it.each([
		["an unfinished row", [candleRow(YESTERDAY, "0")]],
		["a row that opens at 00:00 UTC+8", [candleRow(YESTERDAY - 8 * 60 * MINUTE_MS)]],
		["a row after the requested time", [candleRow(TODAY)]],
		["a repeated row", [candleRow(YESTERDAY), candleRow(YESTERDAY)]],
		["a row without a volume", [candleRow(YESTERDAY).with(7, "")]],
		["a row without a price", [candleRow(YESTERDAY).with(4, "0")]],
		["a row that is cut off", [candleRow(YESTERDAY).slice(0, 6)]],
		["more rows than requested", dailyRows(3)],
	])("fails on %s", async (_name, rows) => {
		server.replies.set(CANDLES, () => okxAnswer(rows));

		await expect(runTimers(createMarketData().getCandles({ ...daily, count: 2 }))).rejects.toThrow(
			"BTC-USDT",
		);
	});

	it("does not request a candle that is not closed yet", async () => {
		await expect(createMarketData().getCandles({ ...daily, lastOpenTime: TODAY })).rejects.toThrow(
			"Requested a candle that is not closed yet",
		);
	});

	it("reads 5-minute candles", async () => {
		const lastOpenTime = YESTERDAY + 30 * MINUTE_MS;
		const rows = Array.from({ length: 10 }, (_, index) =>
			candleRow(lastOpenTime - index * 5 * MINUTE_MS),
		);
		serveCandles(rows);

		const candles = await runTimers(
			createMarketData().getCandles({ ...daily, interval: "5m", lastOpenTime, count: 6 }),
		);

		expect(candles.map(({ openTime }) => (openTime - YESTERDAY) / MINUTE_MS)).toEqual([
			5, 10, 15, 20, 25, 30,
		]);
		expect(server.requests[0]?.params["bar"]).toBe("5m");
		expect(candles[0]).toMatchObject({ baseVolume: "40.125", quoteVolume: "450.5" });
	});
});

describe("quotes from OKX", () => {
	it("returns bid and ask with the time of OKX", async () => {
		serveTickers(500);

		const quotes = await runTimers(createMarketData().getQuotes(["BTC-USDT"]));

		expect(quotes).toEqual([
			{
				instrumentId: "BTC-USDT",
				bid: new Decimal("87654.3"),
				ask: new Decimal("87654.4"),
				timestamp: NOW - 1200,
			},
		]);
		expect(server.requests.map(({ params }) => params)).toEqual([{ instType: "SPOT" }]);
	});

	it("returns an old quote with its time", async () => {
		serveTickers();

		const quotes = await runTimers(createMarketData().getQuotes(["OLD-USDT"]));

		expect(quotes).toMatchObject([{ instrumentId: "OLD-USDT", timestamp: NOW - 3_600_000 }]);
	});

	it("returns no quote that is crossed, empty or unknown", async () => {
		serveTickers();

		const quotes = await runTimers(
			createMarketData().getQuotes(["CROSSED-USDT", "NOBID-USDT", "NOASK-USDT", "GONE-USDT"]),
		);

		expect(quotes).toEqual([]);
	});

	it("leaves out only the quote that cannot be read", async () => {
		const { ts: _ts, ...withoutTime } = tickers.data[1] ?? {};
		server.replies.set(TICKERS, () => okxAnswer([tickers.data[0], withoutTime]));

		const quotes = await runTimers(createMarketData().getQuotes(["OLD-USDT", "BTC-USDT"]));

		expect(quotes).toMatchObject([{ instrumentId: "BTC-USDT" }]);
	});

	it("serves all quotes of a tick with one request, also while it is loading", async () => {
		serveTickers(500);
		const marketData = createMarketData();
		const first = marketData.getQuotes(["BTC-USDT"]);
		await vi.advanceTimersByTimeAsync(250);
		const second = marketData.getQuotes(["OLD-USDT"]);
		await vi.advanceTimersByTimeAsync(250);
		await expect(first).resolves.toHaveLength(1);
		await expect(second).resolves.toHaveLength(1);

		await vi.advanceTimersByTimeAsync(4999);
		await expect(marketData.getQuotes(["BTC-USDT"])).resolves.toHaveLength(1);
		expect(server.requests).toHaveLength(1);

		await vi.advanceTimersByTimeAsync(1);
		await runTimers(marketData.getQuotes(["BTC-USDT"]));
		expect(server.requests).toHaveLength(2);
	});

	it("does not keep a failed answer", async () => {
		server.replies.set(TICKERS, (_request, index) =>
			index === 0 ? okxError("51000") : Response.json(tickers),
		);
		const marketData = createMarketData();
		await expect(runTimers(marketData.getQuotes(["BTC-USDT"]))).rejects.toThrow("51000");

		await expect(runTimers(marketData.getQuotes(["BTC-USDT"]))).resolves.toHaveLength(1);
	});
});

describe("instruments from OKX", () => {
	it("carries the trading rules of OKX and a minimum value of 5 USDT", async () => {
		server.replies.set(INSTRUMENTS, () => Response.json(instruments));

		await expect(runTimers(createMarketData().getInstruments(["BTC-USDT"]))).resolves.toEqual([
			{
				id: "BTC-USDT",
				marketType: "spot",
				tickSize: new Decimal("0.1"),
				lotSize: new Decimal("0.00000001"),
				minQuantity: new Decimal("0.00001"),
				minNotional: new Decimal(5),
				isLive: true,
			},
		]);
		expect(server.requests.map(({ params }) => params)).toEqual([{ instType: "SPOT" }]);
	});

	it("marks an instrument in any other state as not live", async () => {
		server.replies.set(INSTRUMENTS, () => Response.json(instruments));

		await expect(
			runTimers(createMarketData().getInstruments(["HALT-USDT"])),
		).resolves.toMatchObject([{ id: "HALT-USDT", isLive: false }]);
	});

	it("reads the list again after 24 hours", async () => {
		server.replies.set(INSTRUMENTS, () => Response.json(instruments));
		const marketData = createMarketData();
		await runTimers(marketData.getInstruments(["BTC-USDT"]));

		await vi.advanceTimersByTimeAsync(DAY_MS - 10_000);
		await runTimers(marketData.getInstruments(["BTC-USDT"]));
		expect(server.requests).toHaveLength(1);

		await vi.advanceTimersByTimeAsync(10_000);
		await runTimers(marketData.getInstruments(["BTC-USDT"]));
		expect(server.requests).toHaveLength(2);
	});

	it.each([
		["is not listed", "GONE-USDT"],
		["has no trading rules yet", "NEW-USDT"],
		["is not quoted in USDT", "ETH-BTC"],
	])("fails for an instrument that %s", async (_name, instrumentId) => {
		server.replies.set(INSTRUMENTS, () => Response.json(instruments));

		await expect(
			runTimers(createMarketData().getInstruments(["BTC-USDT", instrumentId])),
		).rejects.toThrow(instrumentId);
	});
});

describe("whether OKX trades an instrument", () => {
	it.each([
		["a live one", "BTC-USDT", true],
		["a suspended one", "HALT-USDT", false],
		["one without trading rules yet", "NEW-USDT", false],
		["one that is not listed", "GONE-USDT", false],
	])("answers for %s", async (_name, instrumentId, expected) => {
		server.replies.set(INSTRUMENTS, () => Response.json(instruments));

		await expect(runTimers(createMarketData().isLive(instrumentId))).resolves.toBe(expected);
	});

	it.each<[string, () => Response]>([
		["refused", () => okxError("50011", 429)],
		["empty", () => okxAnswer([])],
	])("fails while the list is %s", async (_name, answer) => {
		server.replies.set(INSTRUMENTS, answer);

		await expect(runTimers(createMarketData().isLive("GONE-USDT"))).rejects.toThrow(INSTRUMENTS);
	});

	it("fails when an old list cannot be loaded again", async () => {
		server.replies.set(INSTRUMENTS, (_request, index) =>
			index === 0 ? Response.json(instruments) : okxError("51000"),
		);
		const marketData = createMarketData();
		await runTimers(marketData.isLive("GONE-USDT"));
		await vi.advanceTimersByTimeAsync(DAY_MS);

		await expect(runTimers(marketData.isLive("GONE-USDT"))).rejects.toThrow("51000");
	});
});

const one = { ...daily, count: 1 };

describe("failures of OKX", () => {
	it.each<[string, () => Response | Promise<Response>]>([
		[
			"a network error",
			() => {
				throw new TypeError("Network connection lost");
			},
		],
		[
			"an answer that is cut off",
			() =>
				new Response(
					new ReadableStream({
						start: (controller) => {
							controller.error(new TypeError("Connection closed"));
						},
					}),
				),
		],
		["HTTP 429", () => okxError("50011", 429)],
		["HTTP 429 without an answer of OKX", () => new Response("slow down", { status: 429 })],
		["HTTP 500", () => okxError("50026", 500)],
		["HTTP 503", () => new Response("<html>", { status: 503 })],
		["an OKX timeout", () => okxError("50004", 400)],
		["code 50001 with HTTP 200", () => okxError("50001")],
		["code 50004 with HTTP 200", () => okxError("50004")],
		["code 50011 with HTTP 200", () => okxError("50011")],
		["code 50013 with HTTP 200", () => okxError("50013")],
		["code 50026 with HTTP 200", () => okxError("50026")],
		["code 50040 with HTTP 200", () => okxError("50040")],
	])("tries again after %s", async (_name, failure) => {
		server.replies.set(CANDLES, async (request, index) =>
			index < 5 ? failure() : okxAnswer(pageOf(dailyRows(5), request)),
		);

		await expect(runTimers(createMarketData().getCandles(one))).resolves.toHaveLength(1);
		expect(server.requests).toHaveLength(6);
	});

	it("gives up after six tries, with a random part of a doubling wait in between", async () => {
		server.replies.set(CANDLES, () => okxError("50011", 429));

		await expect(runTimers(createMarketData().getCandles(one))).rejects.toThrow("50011");

		const times = server.requests.map(({ time }) => time);
		expect(times.slice(1).map((time, index) => time - (times[index] ?? 0))).toEqual([
			1500, 3000, 6000, 12_000, 24_000,
		]);
	});

	it("tries again when no answer arrives within 10 seconds", async () => {
		server.replies.set(CANDLES, async (request, index) =>
			index === 0 ? noAnswer(request) : okxAnswer(pageOf(dailyRows(5), request)),
		);

		await expect(runTimers(createMarketData().getCandles(one))).resolves.toHaveLength(1);

		const [first, second] = server.requests;
		expect((second?.time ?? 0) - (first?.time ?? 0)).toBe(11_500);
	});

	it.each<[string, () => Response]>([
		["an unknown instrument", () => okxError("51001")],
		["HTTP 403", () => new Response("blocked", { status: 403 })],
		["HTTP 404 with a code for success", () => okxAnswer([], 404)],
		["an answer that is not JSON", () => new Response("<html>")],
		["an answer without data", () => Response.json({ code: "0", msg: "" })],
	])("does not try again after %s", async (_name, failure) => {
		server.replies.set(CANDLES, failure);

		await expect(runTimers(createMarketData().getCandles(one))).rejects.toThrow(
			"/market/history-candles",
		);
		expect(server.requests).toHaveLength(1);
	});
});

/** Requests one candle of `count` instruments at the same time. */
function requestMany(marketData: OkxMarketData, count: number, signal?: AbortSignal) {
	return Array.from({ length: count }, async (_, index) =>
		marketData.getCandles({ ...one, instrumentId: `C${index}-USDT` }, { signal }),
	);
}

describe("request limits", () => {
	it("runs at most 4 requests at once", async () => {
		let running = 0;
		const counts: Array<number> = [];
		server.replies.set(CANDLES, async (request) => {
			running += 1;
			counts.push(running);
			const answer = await answerAfter(3000, request, () => okxAnswer([candleRow(YESTERDAY)]));
			running -= 1;
			return answer;
		});

		await runTimers(Promise.all(requestMany(createMarketData(), 12)));

		expect(Math.max(...counts)).toBe(4);
		expect(server.requests).toHaveLength(12);
	});

	it("starts at most 5 requests per second, retries included", async () => {
		server.replies.set(CANDLES, (_request, index) =>
			index % 3 === 0 ? okxError("50011", 429) : okxAnswer([candleRow(YESTERDAY)]),
		);

		await runTimers(Promise.allSettled(requestMany(createMarketData(), 20)));

		const times = server.requests.map(({ time }) => time);
		expect(times.length).toBeGreaterThan(20);
		for (const [index, time] of times.slice(5).entries()) {
			expect(time - (times[index] ?? 0)).toBeGreaterThanOrEqual(1000);
		}
		expect(times[4]).toBe(NOW);
	});

	it("does not occupy a place while waiting for a retry", async () => {
		server.replies.set(CANDLES, (_request, index) =>
			index < 4 ? okxError("50011", 429) : okxAnswer([candleRow(YESTERDAY)]),
		);
		const marketData = createMarketData();
		const all = Promise.all(requestMany(marketData, 5));

		await vi.advanceTimersByTimeAsync(0);
		expect(server.requests.map(({ params }) => params["instId"])).toContain("C4-USDT");
		await runTimers(all);
	});
});

describe("aborting calls to OKX", () => {
	const reason = new Error("Deadline");

	it.each([
		[
			"candles",
			CANDLES,
			async (data: OkxMarketData, signal: AbortSignal) => data.getCandles(one, { signal }),
		],
		[
			"quotes",
			TICKERS,
			async (data: OkxMarketData, signal: AbortSignal) => data.getQuotes(["BTC-USDT"], { signal }),
		],
		[
			"instruments",
			INSTRUMENTS,
			async (data: OkxMarketData, signal: AbortSignal) =>
				data.getInstruments(["BTC-USDT"], { signal }),
		],
	])("ends a running request for %s", async (_name, path, call) => {
		server.replies.set(path, noAnswer);
		const controller = new AbortController();
		const result = expect(call(createMarketData(), controller.signal)).rejects.toThrow(reason);
		await vi.advanceTimersByTimeAsync(1000);

		controller.abort(reason);

		await result;
		expect(server.requests.map(({ signal }) => signal?.aborted)).toEqual([true]);
		await vi.runAllTimersAsync();
		expect(server.requests).toHaveLength(1);
	});

	it("ends the wait for a retry", async () => {
		server.replies.set(CANDLES, () => okxError("50011", 429));
		const controller = new AbortController();
		const call = createMarketData().getCandles(one, { signal: controller.signal });
		const result = expect(call).rejects.toThrow(reason);
		await vi.advanceTimersByTimeAsync(0);

		controller.abort(reason);

		await result;
		await vi.runAllTimersAsync();
		expect(server.requests).toHaveLength(1);
	});

	it("drops requests that have not started, and frees the places of the others", async () => {
		server.replies.set(CANDLES, noAnswer);
		const marketData = createMarketData();
		const controller = new AbortController();
		const calls = Promise.allSettled(requestMany(marketData, 8, controller.signal));
		await vi.advanceTimersByTimeAsync(2000);
		controller.abort(reason);
		await calls;
		expect(server.requests).toHaveLength(4);

		server.replies.set(CANDLES, () => okxAnswer([candleRow(YESTERDAY)]));
		await runTimers(Promise.all(requestMany(marketData, 4)));
		expect(server.requests).toHaveLength(8);
	});

	it("sends nothing for a call that is already aborted", async () => {
		const signal = AbortSignal.abort(reason);
		const marketData = createMarketData();

		await expect(marketData.getCandles(one, { signal })).rejects.toThrow(reason);
		await expect(marketData.getQuotes(["BTC-USDT"], { signal })).rejects.toThrow(reason);
		expect(server.requests).toEqual([]);
	});

	it("keeps a shared request running for the callers that still wait", async () => {
		serveTickers(2000);
		const marketData = createMarketData();
		const controller = new AbortController();
		const aborted = marketData.getQuotes(["BTC-USDT"], { signal: controller.signal });
		const result = expect(aborted).rejects.toThrow(reason);
		const other = marketData.getQuotes(["BTC-USDT"]);
		await vi.advanceTimersByTimeAsync(1000);

		controller.abort(reason);

		await result;
		await expect(runTimers(other)).resolves.toHaveLength(1);
		expect(server.requests).toHaveLength(1);
	});

	it("loads again for a caller that arrives after everyone aborted", async () => {
		server.replies.set(TICKERS, async (request, index) =>
			index === 0 ? noAnswer(request) : Response.json(tickers),
		);
		const marketData = createMarketData();
		const controller = new AbortController();
		const aborted = marketData.getQuotes(["BTC-USDT"], { signal: controller.signal });
		const result = expect(aborted).rejects.toThrow(reason);
		await vi.advanceTimersByTimeAsync(1000);
		controller.abort(reason);

		await expect(runTimers(marketData.getQuotes(["BTC-USDT"]))).resolves.toHaveLength(1);
		await result;
	});
});

const ticker = (instId: string, ageMs: number, volCcy24h: string) => ({
	instId,
	bidPx: "1",
	askPx: "1.01",
	volCcy24h,
	ts: String(NOW - ageMs),
});
const listing = (instId: string, changes: Record<string, string> = {}) => ({
	instId,
	baseCcy: instId.split("-")[0],
	quoteCcy: "USDT",
	instCategory: "1",
	state: "live",
	...changes,
});

async function loadBoth(marketData: OkxMarketData): Promise<void> {
	await runTimers(Promise.all([marketData.getQuotes([]), marketData.getInstruments([])]));
}

describe("measuring OKX", () => {
	it("counts requests, and tells refused from failed ones", async () => {
		server.replies.set(TICKERS, (_request, index) => {
			const replies = [
				okxError("50011", 429),
				okxError("50011"),
				okxError("50040"),
				okxError("50026"),
				new Response("bad gateway", { status: 502 }),
				Response.json(tickers),
			];
			return replies[index] ?? Response.error();
		});
		const marketData = createMarketData();
		await runTimers(marketData.getQuotes([]));

		expect(marketData.takeMeasurement().requests).toEqual({ sent: 6, refused: 3, failed: 2 });
		expect(marketData.takeMeasurement().requests).toEqual({ sent: 0, refused: 0, failed: 0 });
	});

	it("does not count a request that the caller ended as failed", async () => {
		server.replies.set(TICKERS, noAnswer);
		const marketData = createMarketData();
		const controller = new AbortController();
		const quotes = marketData.getQuotes([], { signal: controller.signal });
		const settled = Promise.allSettled([quotes]);
		await vi.advanceTimersByTimeAsync(10);
		controller.abort();
		await settled;

		expect(marketData.takeMeasurement().requests).toEqual({ sent: 1, refused: 0, failed: 0 });
	});

	it("measures the age of the quotes when they arrived, once per answer", async () => {
		server.replies.set(TICKERS, () =>
			okxAnswer([ticker("BTC-USDT", 300, "900"), ticker("QUIET-USDT", 45_000, "100")]),
		);
		server.replies.set(INSTRUMENTS, () => okxAnswer([listing("BTC-USDT"), listing("QUIET-USDT")]));
		const marketData = createMarketData();
		await loadBoth(marketData);
		vi.setSystemTime(Date.now() + 2000);

		expect(marketData.takeMeasurement().quoteAgesMs).toEqual({
			"BTC-USDT": 300,
			"QUIET-USDT": 45_000,
		});
		expect(marketData.takeMeasurement().quoteAgesMs).toEqual({});
	});

	it("measures only the 50 live USDT coins with the largest volume that a universe may hold", async () => {
		const ids = Array.from({ length: 52 }, (_, index) => `C${index}-USDT`);
		const others = [
			listing("USDC-USDT"),
			listing("STETH-USDT"),
			listing("STOCK-USDT", { instCategory: "3" }),
			listing("HALT-USDT", { state: "suspend" }),
			listing("ETH-BTC", { quoteCcy: "BTC" }),
			{ instId: "BROKEN-USDT" },
		];
		server.replies.set(TICKERS, () =>
			okxAnswer([
				...ids.map((id, index) => ticker(id, 100, String(1000 + index * 1000))),
				...others.map(({ instId }) => ticker(instId, 100, "99999999")),
				{ instId: "C51-USDT", ts: "" },
			]),
		);
		server.replies.set(INSTRUMENTS, () => okxAnswer([...ids.map((id) => listing(id)), ...others]));
		const marketData = createMarketData();
		await loadBoth(marketData);

		expect(Object.keys(marketData.takeMeasurement().quoteAgesMs)).toEqual(
			ids.slice(1, 51).toReversed(),
		);
	});
});

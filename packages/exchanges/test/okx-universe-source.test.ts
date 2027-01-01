import {
	DAY_MS,
	reselectUniverse,
	selectUniverse,
	TREND_BASKET_UNIVERSE_RULE,
	UNIVERSE_EXCLUSIONS,
} from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import { OKX_EXCLUSIONS, OkxMarketData, OkxUniverseSource } from "../src/index.ts";
import instruments from "./fixtures/okx/instruments.json" with { type: "json" };
import { noAnswer, okxAnswer, okxError, runTimers, startOkxServer } from "./okx-server.ts";

const MONTH_START = Date.UTC(2026, 11, 1);
const CANDLES = "/market/history-candles";
const INSTRUMENTS = "/public/instruments";

const server = startOkxServer(MONTH_START + 5 * 60_000);

/** A live crypto pair in USDT, listed long ago. */
function pair(baseCcy: string, changes: Partial<(typeof instruments.data)[number]> = {}) {
	return { ...instruments.data[0], baseCcy, instId: `${baseCcy}-USDT`, ...changes };
}

function servePairs(pairs: ReadonlyArray<unknown>): void {
	server.replies.set(INSTRUMENTS, () => okxAnswer(pairs));
}

interface Volumes {
	base?: number;
	/** In USDT. */
	quote?: number;
	/** Number of daily candles since the first one. */
	days?: number;
	/** Days without a candle, counted back from the month start, which is 1 for the day before. */
	gaps?: ReadonlyArray<number>;
}

/** Serves 60 daily candles of every pair unless `volumes` says otherwise. */
function serveVolumes(volumes: Record<string, Volumes> = {}): void {
	server.replies.set(CANDLES, ({ params }) => {
		const {
			base = 1,
			quote = 5_000_000,
			days = 60,
			gaps = [],
		} = volumes[params["instId"] ?? ""] ?? {};
		const rows = Array.from({ length: days }, (_, index) => index + 1)
			.filter((day) => !gaps.includes(day))
			.map((day) => MONTH_START - day * DAY_MS)
			.filter((openTime) => openTime < Number(params["after"]))
			.slice(0, Number(params["limit"]))
			.map((time) => [String(time), "1", "1", "1", "1", String(base), "0", String(quote), "1"]);
		return okxAnswer(rows);
	});
}

function createSource() {
	const marketData = new OkxMarketData({ clock: { now: () => Date.now() } });
	return new OkxUniverseSource(marketData);
}

async function getCandidates() {
	return runTimers(createSource().getCandidates(MONTH_START, TREND_BASKET_UNIVERSE_RULE));
}

/** The result of the registered monthly rule. */
async function reselect() {
	return runTimers(
		reselectUniverse({
			source: createSource(),
			rule: TREND_BASKET_UNIVERSE_RULE,
			monthStart: MONTH_START,
			previous: null,
			delisted: new Set(),
		}),
	);
}

const requestedPairs = () =>
	server.requests.flatMap(({ path, params }) => (path === CANDLES ? [params["instId"]] : []));

describe("candidates from OKX", () => {
	it("are the live USDT pairs that OKX classifies as crypto", async () => {
		servePairs([
			pair("BTC"),
			pair("XAAPL", { instCategory: "3" }),
			pair("GOLD", { instCategory: "4" }),
			pair("UNKNOWN", { instCategory: "" }),
			pair("SOL", { instId: "SOL-USDC", quoteCcy: "USDC" }),
		]);
		serveVolumes();

		const { candidates, unavailable } = await getCandidates();

		expect(candidates.map(({ instrumentId }) => instrumentId)).toEqual(["BTC-USDT"]);
		expect(unavailable).toEqual([]);
		expect(new Set(requestedPairs())).toEqual(new Set(["BTC-USDT"]));
	});

	it.each(["suspend", "preopen", "post_only", "rebase", "test", "settling"])(
		"do not include a pair in state %s, which is unavailable",
		async (state) => {
			servePairs([
				pair("BTC"),
				pair("HALT", { state, listTime: "" }),
				pair("XHALT", { state, instCategory: "3" }),
			]);
			serveVolumes();

			const { universe, unavailable } = await reselect();

			expect(universe.instrumentIds).toEqual(["BTC-USDT"]);
			expect(unavailable).toEqual(["HALT-USDT"]);
			expect(requestedPairs()).not.toContain("HALT-USDT");
		},
	);

	it("count their age from the UTC day of the listing", async () => {
		const oldest = MONTH_START - 365 * DAY_MS;
		servePairs([
			pair("OLD", { listTime: String(oldest + DAY_MS - 1) }),
			pair("YOUNG", { listTime: String(oldest + DAY_MS) }),
		]);
		serveVolumes();

		const { universe } = await reselect();

		expect(universe.instrumentIds).toEqual(["OLD-USDT"]);
		expect(new Set(requestedPairs())).toEqual(new Set(["OLD-USDT"]));
	});

	it("cause no request for candles when either list excludes them", async () => {
		servePairs([pair("BTC"), pair("USDC"), pair("STETH"), pair("PYUSD"), pair("XTSLA")]);
		serveVolumes();

		const { universe } = await reselect();

		expect(universe.instrumentIds).toEqual(["BTC-USDT"]);
		expect(universe.candidateCount).toBe(5);
		expect(new Set(requestedPairs())).toEqual(new Set(["BTC-USDT"]));
	});

	it("fail when a live pair cannot be read", async () => {
		servePairs([pair("BTC"), pair("BAD", { listTime: "" })]);
		serveVolumes();

		await expect(getCandidates()).rejects.toThrow("BAD-USDT");
	});
});

describe("volumes from OKX", () => {
	it("rank in USDT, whatever the quantity", async () => {
		servePairs([pair("MANY"), pair("FEW")]);
		serveVolumes({
			"MANY-USDT": { base: 9e12, quote: 3_000_000 },
			"FEW-USDT": { base: 1, quote: 4_000_000 },
		});

		const { universe } = await reselect();

		expect(universe.instrumentIds).toEqual(["FEW-USDT", "MANY-USDT"]);
	});

	it("count a day without a candle as zero", async () => {
		servePairs([pair("BTC"), pair("HALF"), pair("MOST")]);
		serveVolumes({
			"HALF-USDT": { gaps: [2, ...Array.from({ length: 15 }, (_, index) => 2 * index + 1)] },
			"MOST-USDT": { gaps: [2, 3, 10, 30] },
		});

		const { universe } = await reselect();

		expect(universe.instrumentIds).toEqual(["BTC-USDT", "MOST-USDT"]);
	});

	it.each([
		["is refused to the end", () => okxError("50011", 429)],
		["is an error", () => okxError("51001")],
		["has no candle at all", () => okxAnswer([])],
	])("fail the reselection when one answer %s", async (_name, answer) => {
		servePairs([pair("BTC"), pair("LOST")]);
		serveVolumes();
		const serve = server.replies.get(CANDLES);
		server.replies.set(CANDLES, async (request, index) =>
			request.params["instId"] === "LOST-USDT" || !serve ? answer() : serve(request, index),
		);

		await expect(reselect()).rejects.toThrow(/LOST-USDT|history-candles/u);
	});

	it("fail the reselection when an answer covers fewer days than the coin is listed", async () => {
		servePairs([pair("BTC"), pair("SHORT")]);
		serveVolumes({ "SHORT-USDT": { days: 29 } });

		await expect(reselect()).rejects.toThrow("SHORT-USDT");
	});

	it("stop the other requests after a failure", async () => {
		servePairs([pair("BAD"), ...Array.from({ length: 40 }, (_, index) => pair(`C${index}`))]);
		server.replies.set(CANDLES, async (request) =>
			request.params["instId"] === "BAD-USDT" ? okxError("51001") : noAnswer(request),
		);

		await expect(getCandidates()).rejects.toThrow("51001");

		expect(requestedPairs().length).toBeLessThan(10);
	});
});

describe("the OKX exclusion list", () => {
	it("names a review date and a category for each asset", () => {
		expect(OKX_EXCLUSIONS.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
		expect(OKX_EXCLUSIONS.assets.get("STETH")).toBe("staked");
		expect(OKX_EXCLUSIONS.assets.get("PYUSD")).toBe("stablecoin");
		expect(OKX_EXCLUSIONS.assets.get("XTSLA")).toBe("tokenized-stock");
	});

	it("adds to the registered list, which does not change", () => {
		const both = [...OKX_EXCLUSIONS.assets.keys()].filter((asset) =>
			UNIVERSE_EXCLUSIONS.assets.has(asset),
		);
		expect(both).toEqual([]);
		expect(UNIVERSE_EXCLUSIONS.reviewedOn).toBe("2026-12-31");
		expect(UNIVERSE_EXCLUSIONS.assets.size).toBe(80);
	});

	it("does not apply to candidates of another source", () => {
		const { universe } = selectUniverse(
			[
				{
					instrumentId: "STETH-USDT",
					marketType: "spot",
					baseAsset: "STETH",
					quoteAsset: "USDT",
					listedAt: 0,
					dailyQuoteVolumes: Array.from({ length: 30 }, (_, index) => ({
						openTime: MONTH_START - (index + 1) * DAY_MS,
						quoteVolume: 5_000_000,
					})),
				},
			],
			MONTH_START,
			TREND_BASKET_UNIVERSE_RULE,
		);
		expect(universe).toEqual(["STETH-USDT"]);
	});
});

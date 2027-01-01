import type {
	CandidateList,
	Quote,
	Strategy,
	StrategyInput,
	UniverseRule,
	UniverseSource,
} from "@crypto-bot-edge/core";
import {
	AccountEngine,
	createStrategy,
	DAY_MS,
	Decimal,
	MemoryAccountStore,
	parseTradingAccountConfig,
} from "@crypto-bot-edge/core";
import { describe, expect, it, vi } from "vite-plus/test";
import { MemoryPaperStore, PaperExchange, RecordedMarketData } from "../src/index.ts";

const FIRST_DAY = Date.UTC(2025, 11, 1);
const DAY_COUNT = 120;
const COINS = ["A-USDT", "B-USDT", "C-USDT", "D-USDT"];
const at = (month: number, day: number, minutes = 35) =>
	Date.UTC(2026, month - 1, day) + minutes * 60_000;

const RULE: UniverseRule = {
	size: 2,
	quoteAsset: "USDT",
	minListedDays: 0,
	volumeDays: 3,
	medianVolumeAbove: 1,
	exclusions: { reviewedOn: "2026-01-01", assets: new Map() },
};

/** Every day of the recorded period, except those in `without`. */
function recordedDays(without: ReadonlyArray<number> = []) {
	return Array.from({ length: DAY_COUNT }, (_, day) => FIRST_DAY + day * DAY_MS).filter(
		(day) => !without.includes(day),
	);
}

/** Lists each coin with a volume for every month that is named in `volumes`, by its start. */
class TestUniverseSource implements UniverseSource {
	readonly requests: Array<string> = [];
	volumes: Record<string, Record<string, number>> = {};
	unavailable: Array<string> = [];
	failure: Error | null = null;

	async getCandidates(monthStart: number): Promise<CandidateList> {
		const month = new Date(monthStart).toISOString();
		this.requests.push(month);
		if (this.failure) {
			throw this.failure;
		}
		const candidates = Object.entries(this.volumes[month.slice(0, 7)] ?? {}).map(
			([instrumentId, quoteVolume]) => ({
				instrumentId,
				marketType: "spot" as const,
				baseAsset: instrumentId.replace("-USDT", ""),
				quoteAsset: "USDT",
				listedAt: FIRST_DAY,
				dailyQuoteVolumes: [1, 2, 3].map((day) => ({
					openTime: monthStart - day * DAY_MS,
					quoteVolume,
				})),
			}),
		);
		return { candidates, unavailable: this.unavailable };
	}
}

/** Has quotes at 100 also before the recorded ones start. */
class EarlyMarketData extends RecordedMarketData {
	now = 0;
	withoutQuote: Array<string> = [];

	override async getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>> {
		const price = new Decimal(100);
		return this.now % DAY_MS < 35 * 60_000
			? instrumentIds.flatMap((instrumentId) =>
					this.withoutQuote.includes(instrumentId)
						? []
						: [{ instrumentId, bid: price, ask: price, timestamp: this.now }],
				)
			: super.getQuotes(instrumentIds);
	}
}

/**
 * Four coins at a constant price of 100 without costs. The strategy holds 10% in each coin of its
 * universe, with one long model. January selects A and B, and February and March select B and C.
 */
function setUp({
	noTrades = {},
	noCandles = {},
	universe = { kind: "monthly", rule: RULE },
}: {
	/** Days without a fill price, by instrument id. */
	noTrades?: Record<string, ReadonlyArray<number>>;
	noCandles?: Record<string, ReadonlyArray<number>>;
	universe?: Strategy["universe"];
} = {}) {
	const clock = { time: at(1, 1), now: () => clock.time };
	const marketData = new EarlyMarketData(
		COINS.map((id) => ({
			id,
			marketType: "spot",
			tickSize: new Decimal("0.01"),
			lotSize: new Decimal("0.01"),
			minNotional: new Decimal(1),
			candles: recordedDays(noCandles[id]).map((openTime) => ({
				openTime,
				open: 100,
				high: 100,
				low: 100,
				close: 100,
				volume: 1,
			})),
			fillVolumes: recordedDays(noTrades[id]).map((day) => ({
				openTime: day + 5 * 60_000,
				baseVolume: "1",
				quoteVolume: "100",
			})),
		})),
		clock,
	);
	const config = parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "fixed-weight", interval: "1d", weights: { "A-USDT": 0.1 } },
		risk: { maxUnpricedWeight: "1" },
		execution: { cashBuffer: "0", minTradeWeight: "0", driftBand: "0.2" },
		paper: { initialCash: "10000", feeRate: "0", slippageRate: "0" },
	});
	const store = new MemoryAccountStore();
	const source = new TestUniverseSource();
	source.volumes = {
		"2026-01": { "A-USDT": 9, "B-USDT": 8, "C-USDT": 7, "D-USDT": 6 },
		"2026-02": { "A-USDT": 1, "B-USDT": 8, "C-USDT": 9, "D-USDT": 6 },
		"2026-03": { "A-USDT": 1, "B-USDT": 8, "C-USDT": 9, "D-USDT": 6 },
	};
	const exchange = new PaperExchange({
		marketData,
		store: new MemoryPaperStore(),
		lastPrices: store,
		...config.paper,
	});
	const model = { weight: 0.1 };
	const inputs: Array<StrategyInput> = [];
	const strategy: Strategy = {
		...createStrategy(config.strategy),
		universe,
		decide: (input) => {
			inputs.push(input);
			return {
				targets: new Map(input.universe.map((id) => [id, model.weight])),
				longModelCounts: new Map(input.universe.map((id) => [id, 1])),
				state: null,
			};
		},
	};
	const createEngine = () =>
		new AccountEngine({
			config,
			strategy,
			marketData,
			exchange,
			store,
			clock,
			universeSource: source,
		});
	const tickAt = async (time: number) => {
		clock.time = time;
		marketData.now = time;
		await createEngine().tick();
	};
	/** Ticks one engine that is not restarted in between. */
	const tickAllAt = async (times: ReadonlyArray<number>, beforeTick: (time: number) => void) => {
		const engine = createEngine();
		for (const time of times) {
			clock.time = time;
			marketData.now = time;
			beforeTick(time);
			await engine.tick();
		}
	};
	const orders = () =>
		[...store.orders.values()].map(
			({ side, instrumentId, quantity, status }) =>
				`${side} ${quantity} ${instrumentId.slice(0, 1)} ${status}`,
		);
	const eventsOf = (type: string) => store.events.filter((event) => event.type === type);
	return {
		store,
		source,
		exchange,
		model,
		inputs,
		createEngine,
		tickAt,
		tickAllAt,
		orders,
		eventsOf,
		marketData,
	};
}

const BUY_A_AND_B = ["buy 10 A filled", "buy 10 B filled"];

describe("reselection on the first of a month", () => {
	it("keeps the universe until then, and trades the new one in that cycle", async () => {
		const { store, source, inputs, tickAt, orders, eventsOf } = setUp();
		await tickAt(at(1, 1));
		await tickAt(at(1, 31));
		expect(source.requests).toEqual(["2026-01-01T00:00:00.000Z"]);
		expect(orders()).toEqual(BUY_A_AND_B);

		await tickAt(at(2, 1));
		expect(source.requests.slice(1)).toEqual(["2026-02-01T00:00:00.000Z"]);
		expect(inputs.at(-1)?.universe).toEqual(["C-USDT", "B-USDT"]);
		expect(orders().slice(2)).toEqual(["sell 10 A filled", "buy 10 C filled"]);
		expect(store.getExecutedCounts()).toEqual({ "A-USDT": 0, "B-USDT": 1, "C-USDT": 1 });
		expect(store.getUniverse()).toEqual({
			monthStart: Date.UTC(2026, 1, 1),
			instrumentIds: ["C-USDT", "B-USDT"],
			candidateCount: 4,
		});
		expect(eventsOf("universe-reselected").at(-1)?.data).toEqual({
			monthStart: Date.UTC(2026, 1, 1),
			universe: ["C-USDT", "B-USDT"],
			added: ["C-USDT"],
			dropped: ["A-USDT"],
			unavailable: [],
		});
	});

	it("uses the data of the month start when it runs late", async () => {
		const { source, inputs, tickAt } = setUp();
		await tickAt(at(1, 20));
		await tickAt(at(2, 17));
		expect(source.requests).toEqual(["2026-01-01T00:00:00.000Z", "2026-02-01T00:00:00.000Z"]);
		expect(inputs.map(({ universe }) => universe)).toEqual([
			["A-USDT", "B-USDT"],
			["C-USDT", "B-USDT"],
		]);
	});

	it("starts an entrant at an executed count of 0, whatever it was before it left", async () => {
		const { store, source, model, tickAt, orders } = setUp({
			noTrades: { "A-USDT": [Date.UTC(2026, 1, 1)] },
		});
		await tickAt(at(1, 1));
		await tickAt(at(2, 1));
		expect(orders()).toContain("sell 10 A rejected");
		expect(store.getExecutedCounts()["A-USDT"]).toBe(1);

		source.volumes["2026-03"] = { "A-USDT": 9, "B-USDT": 8, "C-USDT": 1 };
		model.weight = 0.11;
		await tickAt(at(3, 1));
		expect(orders().slice(-2)).toEqual(["sell 10 C filled", "buy 1 A filled"]);
	});

	it("changes nothing when the alarm repeats, also after a restart", async () => {
		const { store, source, tickAt } = setUp();
		await tickAt(at(1, 1));
		await tickAt(at(2, 1));
		const read = () => structuredClone([store.getUniverse(), store.orders, store.events]);
		const before = read();
		await tickAt(at(2, 1));
		await tickAt(at(2, 1, 40));
		expect(read()).toEqual(before);
		expect(source.requests).toHaveLength(2);
	});

	it("saves neither the universe nor the cycle when the save fails", async () => {
		const { store, tickAt, orders, eventsOf } = setUp();
		await tickAt(at(1, 1));
		vi.spyOn(store, "saveCycle").mockImplementationOnce(() => {
			throw new Error("storage failed");
		});
		await expect(tickAt(at(2, 1))).rejects.toThrow("storage failed");
		expect(store.getUniverse()?.instrumentIds).toEqual(["A-USDT", "B-USDT"]);
		expect(store.cycles.size).toBe(1);
		expect(eventsOf("universe-reselected")).toHaveLength(1);

		await tickAt(at(2, 1));
		expect(store.getUniverse()?.instrumentIds).toEqual(["C-USDT", "B-USDT"]);
		expect(orders().slice(2)).toEqual(["sell 10 A filled", "buy 10 C filled"]);
	});

	it("does not save the universe while most of its candles are missing", async () => {
		const { store, tickAt, orders, eventsOf } = setUp({
			noCandles: { "B-USDT": [Date.UTC(2026, 0, 31)], "C-USDT": [Date.UTC(2026, 0, 31)] },
		});
		await tickAt(at(1, 1));
		await tickAt(at(2, 1));
		expect(store.getUniverse()?.instrumentIds).toEqual(["A-USDT", "B-USDT"]);
		expect(orders()).toEqual(BUY_A_AND_B);
		expect(eventsOf("universe-reselected")).toHaveLength(1);
	});

	it("records a failure also when the decision is postponed", async () => {
		const lostDay = [Date.UTC(2026, 0, 31)];
		const { source, tickAt, eventsOf } = setUp({
			noCandles: { "A-USDT": lostDay, "B-USDT": lostDay },
		});
		await tickAt(at(1, 1));
		source.failure = new Error("timeout");
		await tickAt(at(2, 1));
		await tickAt(at(2, 1, 40));
		expect(eventsOf("decision-postponed")).toHaveLength(1);
		expect(eventsOf("reselection-failed")).toHaveLength(1);
	});
});

describe("a reselection that fails before 00:35", () => {
	it("postpones the decision, which then uses the one that succeeds at 00:20", async () => {
		const { store, source, tickAt, orders, eventsOf } = setUp();
		await tickAt(at(1, 1));
		source.failure = new Error("timeout");
		await tickAt(at(2, 1, 5));
		await tickAt(at(2, 1, 10));
		expect(store.cycles.size).toBe(1);
		expect(store.getUniverse()?.instrumentIds).toEqual(["A-USDT", "B-USDT"]);
		expect(eventsOf("decision-postponed").map(({ data }) => data)).toEqual([
			{
				candleOpenTime: Date.UTC(2026, 0, 31),
				missing: [],
				reselectionError: "Error: timeout",
			},
		]);

		source.failure = null;
		await tickAt(at(2, 1, 20));
		expect(store.cycles.size).toBe(2);
		expect(store.getUniverse()?.instrumentIds).toEqual(["C-USDT", "B-USDT"]);
		expect(orders().slice(2)).toEqual(["sell 10 A filled", "buy 10 C filled"]);
		expect(eventsOf("reselection-failed")).toEqual([]);
	});

	it("keeps one that succeeded while the decision still waits for a quote", async () => {
		const { store, source, marketData, tickAt, tickAllAt } = setUp();
		await tickAt(at(1, 1));
		await tickAllAt([at(2, 1, 20), at(2, 1, 25), at(2, 1, 35)], (time) => {
			marketData.withoutQuote = time < at(2, 1, 35) ? ["B-USDT"] : [];
			source.failure = time > at(2, 1, 20) ? new Error("timeout") : null;
		});
		expect(source.requests).toHaveLength(2);
		expect(store.getUniverse()?.instrumentIds).toEqual(["C-USDT", "B-USDT"]);
	});

	it("gives way to the old universe at 00:35", async () => {
		const { store, source, model, tickAt, orders, eventsOf } = setUp();
		await tickAt(at(1, 1));
		source.failure = new Error("timeout");
		model.weight = 0.15;
		await tickAt(at(2, 1, 34));
		expect(store.cycles.size).toBe(1);
		await tickAt(at(2, 1, 35));
		expect(orders().slice(2)).toEqual(["buy 5 A filled", "buy 5 B filled"]);
		expect(eventsOf("reselection-failed")).toHaveLength(1);
	});

	it("leaves a day without orders at 00:35 when there is no universe at all", async () => {
		const { store, source, tickAt, orders } = setUp();
		source.failure = new Error("timeout");
		await tickAt(at(1, 1, 34));
		expect(store.cycles.size).toBe(0);
		await tickAt(at(1, 1, 35));
		expect(store.cycles.size).toBe(1);
		expect(orders()).toEqual([]);
	});
});

describe("a failed reselection", () => {
	it.each<{ problem: string; breakSource: (source: TestUniverseSource) => void }>([
		{
			problem: "a timeout",
			breakSource: (source) => {
				source.failure = new Error("timeout");
			},
		},
		{
			problem: "an empty list",
			breakSource: (source) => {
				source.volumes["2026-02"] = {};
			},
		},
		{
			problem: "a list under half its previous size",
			breakSource: (source) => {
				source.volumes["2026-02"] = { "C-USDT": 9 };
			},
		},
		{
			problem: "a list without volumes",
			breakSource: (source) => {
				source.volumes["2026-02"] = { "A-USDT": 0, "B-USDT": 0, "C-USDT": 0, "D-USDT": 0 };
			},
		},
		{
			problem: "an invalid volume",
			breakSource: (source) => {
				source.volumes["2026-02"] = { "A-USDT": Number.NaN, "B-USDT": 8, "C-USDT": 9 };
			},
		},
	])("keeps trading the old universe after $problem, and retries the next day", async (test) => {
		const { store, source, model, tickAt, orders, eventsOf } = setUp();
		await tickAt(at(1, 1));
		const { volumes } = source;
		source.volumes = { ...volumes };
		test.breakSource(source);
		model.weight = 0.15;
		await tickAt(at(2, 1));
		await tickAt(at(2, 1, 40));
		expect(source.requests).toHaveLength(2);
		expect(store.getUniverse()).toMatchObject({
			monthStart: Date.UTC(2026, 0, 1),
			instrumentIds: ["A-USDT", "B-USDT"],
		});
		expect(orders().slice(2)).toEqual(["buy 5 A filled", "buy 5 B filled"]);
		expect(eventsOf("reselection-failed").map(({ data }) => data)).toEqual([
			{ monthStart: Date.UTC(2026, 1, 1), error: expect.any(String) },
		]);

		source.volumes = volumes;
		source.failure = null;
		await tickAt(at(2, 2));
		expect(source.requests.at(-1)).toBe("2026-02-01T00:00:00.000Z");
		expect(orders().slice(4)).toEqual(["sell 15 A filled", "buy 15 C filled"]);
	});

	it("accepts a list of exactly half its previous size", async () => {
		const { store, source, tickAt } = setUp();
		await tickAt(at(1, 1));
		source.volumes["2026-02"] = { "C-USDT": 9, "D-USDT": 8 };
		await tickAt(at(2, 1));
		expect(store.getUniverse()?.instrumentIds).toEqual(["C-USDT", "D-USDT"]);
	});

	it("leaves out only the instrument that is unknown or suspended", async () => {
		const { store, source, tickAt, eventsOf } = setUp();
		await tickAt(at(1, 1));
		source.unavailable = ["C-USDT"];
		await tickAt(at(2, 1));
		expect(store.getUniverse()?.instrumentIds).toEqual(["B-USDT", "D-USDT"]);
		expect(eventsOf("reselection-failed")).toEqual([]);
	});

	it("creates no orders without a stored universe, and tries again the next day", async () => {
		const { store, source, inputs, tickAt, orders, eventsOf } = setUp();
		source.failure = new Error("timeout");
		await tickAt(at(1, 1));
		await tickAt(at(1, 1, 40));
		expect(source.requests).toHaveLength(1);
		expect(store.getUniverse()).toBeNull();
		expect(orders()).toEqual([]);
		expect(inputs).toEqual([]);
		expect(eventsOf("reselection-failed")).toHaveLength(1);

		source.failure = null;
		await tickAt(at(1, 2));
		expect(orders()).toEqual(BUY_A_AND_B);
	});
});

describe("a settled instrument", () => {
	it("leaves its slot empty until a later reselection, and is not missing data", async () => {
		const goneFrom = at(1, 5, 0);
		const { store, source, exchange, inputs, createEngine, tickAt, eventsOf } = setUp({
			noCandles: { "A-USDT": recordedDays().filter((day) => day >= goneFrom) },
		});
		await tickAt(at(1, 1));
		await exchange.settleDelisted("A-USDT", "settlement");
		createEngine().markDelisted("A-USDT");
		createEngine().markDelisted("A-USDT");
		await tickAt(at(1, 14));
		expect(inputs.at(-1)?.universe).toEqual(["B-USDT"]);
		expect(eventsOf("instrument-frozen")).toEqual([]);
		expect(eventsOf("instrument-delisted")).toHaveLength(1);
		expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual(["B-USDT"]);
		expect(source.requests).toHaveLength(1);

		source.volumes["2026-02"] = { "A-USDT": 9, "B-USDT": 8, "C-USDT": 7 };
		await tickAt(at(2, 1));
		expect(store.getUniverse()?.instrumentIds).toEqual(["B-USDT", "C-USDT"]);
	});

	it("does not stop the rest of a fixed universe", async () => {
		const instrumentIds = ["A-USDT", "B-USDT", "C-USDT"];
		const goneDays = recordedDays().filter((day) => day >= at(1, 5, 0));
		const { exchange, inputs, createEngine, tickAt, orders } = setUp({
			universe: { kind: "fixed", instrumentIds },
			noCandles: { "A-USDT": goneDays, "B-USDT": goneDays },
		});
		await tickAt(at(1, 1));
		for (const id of ["A-USDT", "B-USDT"]) {
			await exchange.settleDelisted(id, `settlement:${id}`);
			createEngine().markDelisted(id);
		}
		await tickAt(at(1, 14));
		expect(inputs.at(-1)?.universe).toEqual(["C-USDT"]);
		expect(orders()).toHaveLength(3);
	});
});

describe("a fixed universe", () => {
	it("is never stored and needs no source", async () => {
		const { store, source, tickAt, orders } = setUp({
			universe: { kind: "fixed", instrumentIds: ["D-USDT"] },
		});
		await tickAt(at(1, 1));
		await tickAt(at(2, 1));
		expect(store.getUniverse()).toBeNull();
		expect(source.requests).toEqual([]);
		expect(orders()).toEqual(["buy 10 D filled"]);
	});
});

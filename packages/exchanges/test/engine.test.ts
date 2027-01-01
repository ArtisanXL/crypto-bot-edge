import type {
	Candle,
	CandleRequest,
	Instrument,
	MarketOrder,
	OrderReport,
	Quote,
	Strategy,
	StrategyInput,
	TradingAccountConfigInput,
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
import {
	MemoryPaperStore,
	PaperExchange,
	SYNTHETIC_INSTRUMENTS,
	SyntheticMarketData,
} from "../src/index.ts";

const START = Date.UTC(2026, 0, 2, 0, 5);
/** From `START` to 00:35 UTC, when a decision no longer waits for late data. */
const WAIT_MS = 30 * 60_000;
const WEIGHTS = { "BTC-USDT": 0.15, "ETH-USDT": 0.15, "SOL-USDT": 0.15 };

class TestMarketData extends SyntheticMarketData {
	priceFactor = 1;
	/** Replaces bid and ask of every instrument. */
	fixedPrice: number | null = null;
	quoteDelayMs = 0;
	/** Replaces bid and ask of single instruments. */
	fixedQuotes: Record<string, [bid: string, ask: string]> = {};
	/** Instruments whose newest candle has not arrived. */
	withoutCandle: Array<string> = [];
	/** Open time of the first candle by instrument id. Others have an endless history. */
	listedAt: Record<string, number> = {};
	readonly requests: Array<CandleRequest> = [];
	withoutQuote: Array<string> = [];
	/** Instruments whose quote has lost its bid. */
	withoutBid: Array<string> = [];
	/** Instruments whose quote is one hour old. */
	withOldQuote: Array<string> = [];
	/** Instruments whose candle request fails. */
	withFailingCandles: Array<string> = [];
	notLive: Array<string> = [];
	/** Number of quote requests that fail from now on. */
	failingQuoteRequests = 0;

	override async getInstruments(instrumentIds: ReadonlyArray<string>): Promise<Array<Instrument>> {
		const instruments = await super.getInstruments(instrumentIds);
		return instruments.map((instrument) =>
			this.notLive.includes(instrument.id) ? { ...instrument, isLive: false } : instrument,
		);
	}

	override async getCandles(request: CandleRequest): Promise<Array<Candle>> {
		this.requests.push(request);
		if (this.withFailingCandles.includes(request.instrumentId)) {
			throw new Error("candles unavailable");
		}
		const listedAt = this.listedAt[request.instrumentId] ?? 0;
		const allCandles = await super.getCandles(request);
		const candles = allCandles.filter(({ openTime }) => openTime >= listedAt);
		return this.withoutCandle.includes(request.instrumentId) ? candles.slice(0, -1) : candles;
	}

	override async getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>> {
		if (this.failingQuoteRequests > 0) {
			this.failingQuoteRequests -= 1;
			throw new Error("quotes unavailable");
		}
		const allQuotes = await super.getQuotes(
			instrumentIds.filter((id) => !this.withoutQuote.includes(id)),
		);
		const quotes = allQuotes
			.map((quote) =>
				this.withOldQuote.includes(quote.instrumentId)
					? { ...quote, timestamp: quote.timestamp - 3_600_000 }
					: quote,
			)
			.map((quote) => {
				const [bid, ask] = this.fixedQuotes[quote.instrumentId] ?? [quote.bid, quote.ask];
				return { ...quote, bid: new Decimal(bid), ask: new Decimal(ask) };
			});
		if (this.fixedPrice !== null) {
			const price = new Decimal(this.fixedPrice);
			return quotes.map((quote) => ({
				...quote,
				bid: price,
				ask: price,
				timestamp: quote.timestamp - this.quoteDelayMs,
			}));
		}
		return quotes.map((quote) => ({
			...quote,
			bid: this.withoutBid.includes(quote.instrumentId)
				? new Decimal(0)
				: quote.bid.times(this.priceFactor),
			ask: quote.ask.times(this.priceFactor),
			timestamp: quote.timestamp - this.quoteDelayMs,
		}));
	}
}

class TestExchange extends PaperExchange {
	readonly submitted: Array<MarketOrder> = [];
	readonly canceled: Array<string> = [];
	openOrders: Array<OrderReport> = [];
	failure: "none" | "lost-request" | "lost-response" = "none";
	/** Fills only this quantity of each order and cancels the rest. */
	partialFill: string | null = null;
	/** Orders whose outcome the exchange does not tell yet, reported as open. */
	hidesOutcome = false;
	onSubmit: (order: MarketOrder) => void = () => {};

	override async submitOrder(order: MarketOrder): Promise<OrderReport> {
		this.submitted.push(order);
		this.onSubmit(order);
		if (this.failure === "lost-request") {
			throw new Error("timeout");
		}
		const report = await super.submitOrder(
			this.partialFill === null ? order : { ...order, quantity: new Decimal(this.partialFill) },
		);
		if (this.partialFill !== null) {
			return { ...report, status: "canceled" };
		}
		if (this.hidesOutcome) {
			return { ...report, status: "open", filledQuantity: new Decimal(0) };
		}
		if (this.failure === "lost-response") {
			throw new Error("timeout");
		}
		return report;
	}

	override async getOrder(instrumentId: string, id: string): Promise<OrderReport | null> {
		const report = await super.getOrder(instrumentId, id);
		return report && this.hidesOutcome
			? { ...report, status: "open", filledQuantity: new Decimal(0) }
			: report;
	}

	override async getOpenOrders(): Promise<Array<OrderReport>> {
		return this.openOrders;
	}

	override async cancelOrder(_instrumentId: string, clientOrderId: string): Promise<void> {
		this.canceled.push(clientOrderId);
	}
}

function setUp(
	strategyOverrides: Partial<Strategy> = {},
	risk: TradingAccountConfigInput["risk"] = {},
	overrides: Partial<Pick<TradingAccountConfigInput, "execution" | "paper">> = {},
	needsFreshQuotes = false,
) {
	const clock = { time: START, now: () => clock.time };
	const config = parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "fixed-weight", interval: "1d", weights: WEIGHTS },
		risk,
		execution: {},
		paper: { initialCash: "10000", feeRate: "0.001", slippageRate: "0.0005" },
		...overrides,
	});
	const marketData = new TestMarketData({
		instruments: SYNTHETIC_INSTRUMENTS,
		seed: 1,
		spreadRate: 0.0002,
		clock,
	});
	const store = new MemoryAccountStore();
	const exchange = new TestExchange({
		marketData,
		store: new MemoryPaperStore(),
		lastPrices: store,
		...config.paper,
		...(needsFreshQuotes && {
			quoteFreshness: { clock, maxAgeMs: config.risk.maxQuoteAgeMs },
		}),
		maxSpread: config.risk.maxSpread,
	});
	const strategy = { ...createStrategy(config.strategy), ...strategyOverrides };
	const createEngine = (changes: Partial<Strategy> = {}) =>
		new AccountEngine({
			config,
			strategy: { ...strategy, ...changes },
			marketData,
			exchange,
			store,
			clock,
		});
	const statuses = () => [...store.orders.values()].map((order) => order.status);
	return { clock, marketData, store, exchange, engine: createEngine(), createEngine, statuses };
}

describe("rebalancing", () => {
	it("moves the account to the target portfolio", async () => {
		const { engine, exchange, statuses } = setUp();
		await engine.tick();
		const { equity, cash, positions } = await exchange.getSnapshot();
		expect(statuses()).toEqual(["filled", "filled", "filled"]);
		expect([...positions.keys()]).toEqual(["BTC-USDT", "ETH-USDT", "SOL-USDT"]);
		expect(cash.div(equity).toNumber()).toBeCloseTo(0.5545, 3);
		expect(equity.lt(10_000)).toBe(true);
	});

	it("decides once per closed candle, also after a restart", async () => {
		const { engine, createEngine, clock, store, exchange } = setUp();
		await engine.tick();
		clock.time += 3_600_000;
		await createEngine().tick();
		expect(store.cycles.size).toBe(1);
		expect(exchange.submitted).toHaveLength(3);
		clock.time += DAY_MS;
		await engine.tick();
		expect(store.cycles.size).toBe(2);
	});

	it("tells the strategy which candle and universe it decides on", async () => {
		const inputs: Array<Pick<StrategyInput, "candleOpenTime" | "universe">> = [];
		const { engine } = setUp({
			decide: ({ candleOpenTime, universe }) => {
				inputs.push({ candleOpenTime, universe });
				return { targets: new Map(), state: null };
			},
		});
		await engine.tick();
		expect(inputs).toEqual([
			{ candleOpenTime: Date.UTC(2026, 0, 1), universe: ["BTC-USDT", "ETH-USDT", "SOL-USDT"] },
		]);
	});

	it("keeps the previous plan when the next cycle cannot be saved", async () => {
		const { engine, marketData, store, clock, statuses } = setUp();
		marketData.quoteDelayMs = 60_000;
		clock.time = Date.UTC(2026, 0, 2, 23, 55);
		await engine.tick();
		const previousOrders = [...store.orders.values()];

		clock.time = Date.UTC(2026, 0, 3, 0, 35);
		vi.spyOn(store, "saveCycle").mockImplementationOnce(() => {
			throw new Error("storage failed");
		});
		await expect(engine.tick()).rejects.toThrow("storage failed");
		expect([...store.orders.values()]).toEqual(previousOrders);
		expect(store.cycles.size).toBe(1);

		await engine.tick();
		expect(statuses()).toEqual(["expired", "expired", "expired", "planned", "planned", "planned"]);
		expect(store.events.filter(({ data }) => data["reason"] === "superseded")).toHaveLength(3);
	});

	it("does not trade when the strategy targets an unknown instrument", async () => {
		const { engine, exchange, store } = setUp({
			decide: () => ({ targets: new Map([["DOGE-USDT", 0.1]]), state: null }),
		});
		await expect(engine.tick()).rejects.toThrow("outside its universe");
		expect(exchange.submitted).toEqual([]);
		expect(store.cycles.size).toBe(0);
	});

	it("blocks targets above the risk limits", async () => {
		const { engine, statuses } = setUp({
			decide: () => ({ targets: new Map([["BTC-USDT", 0.5]]), state: null }),
		});
		await engine.tick();
		expect(statuses()).toEqual(["blocked"]);
	});
});

describe("a changed strategy", () => {
	it.each<{ change: string; changes: Partial<Strategy> }>([
		{ change: "id", changes: { id: "renamed" } },
		{ change: "version", changes: { version: "2" } },
		{ change: "parameter", changes: { parameters: { weight: 0.2 } } },
	])("does not decide a candle again after a new $change", async ({ changes }) => {
		const { engine, createEngine, clock, store, exchange } = setUp();
		await engine.tick();
		await createEngine(changes).tick();
		expect(store.cycles.size).toBe(1);
		expect(exchange.submitted).toHaveLength(3);
		clock.time += DAY_MS;
		await createEngine(changes).tick();
		expect(store.cycles.size).toBe(2);
	});

	it("does not decide twice at one close when the interval gets shorter", async () => {
		const { engine, createEngine, clock, store } = setUp();
		await engine.tick();
		await createEngine({ interval: "4h" }).tick();
		expect(store.cycles.size).toBe(1);
		clock.time += 4 * 3_600_000;
		await createEngine({ interval: "4h" }).tick();
		expect(store.cycles.size).toBe(2);
	});

	it("decides the next daily candle when the interval gets longer", async () => {
		const { createEngine, clock, store } = setUp({ interval: "4h" });
		clock.time += 12 * 3_600_000;
		await createEngine().tick();
		await createEngine({ interval: "1d" }).tick();
		expect(store.cycles.size).toBe(1);
		clock.time += 12 * 3_600_000;
		await createEngine({ interval: "1d" }).tick();
		expect(store.cycles.size).toBe(2);
		expect(store.getLatestCycle()?.candleOpenTime).toBe(Date.UTC(2026, 0, 2));
	});

	it("does not decide a candle again after a flatten", async () => {
		const { engine, createEngine, store, statuses } = setUp();
		await engine.tick();
		engine.requestFlatten("test");
		await engine.continueFlatten();
		engine.releaseKillSwitch("test");
		await createEngine({ version: "2" }).tick();
		expect([...store.cycles.values()].map(({ kind }) => kind)).toEqual(["rebalance", "flatten"]);
		expect(statuses()).toHaveLength(6);
	});
});

/** Number of candles and day of the first one, counted from 2026-01-01, for each instrument. */
function forAll(count: number, firstDay: number) {
	return Object.fromEntries(Object.keys(WEIGHTS).map((id) => [id, [count, firstDay]]));
}

describe("strategy state and history", () => {
	const DAY_ONE = Date.UTC(2026, 0, 1);

	/** A strategy that counts its decisions in its state, and records what it was given. */
	function setUpHistory() {
		const inputs: Array<{ state: unknown; candles: Record<string, [number, number]> }> = [];
		const setup = setUp({
			id: "counter",
			parameters: { lookbacks: [2, 3] },
			history: { withState: 3, withoutState: 720 },
			decide: ({ candles, state }) => {
				inputs.push({
					state,
					candles: Object.fromEntries(
						[...candles].map(([id, series]) => [
							id,
							[series.length, ((series[0]?.openTime ?? 0) - DAY_ONE) / DAY_MS],
						]),
					),
				});
				return { targets: new Map(), state: typeof state === "number" ? state + 1 : 1 };
			},
		});
		const decideAfterDays = async (days: number, changes: Partial<Strategy> = {}) => {
			setup.clock.time += days * DAY_MS;
			await setup.createEngine(changes).tick();
			return inputs.at(-1);
		};
		return { ...setup, inputs, decideAfterDays };
	}

	it("requests a long history without state and a short one with it", async () => {
		const { decideAfterDays } = setUpHistory();
		expect(await decideAfterDays(0)).toEqual({ state: null, candles: forAll(720, -719) });
		expect(await decideAfterDays(1)).toEqual({ state: 1, candles: forAll(3, -1) });
	});

	it.each<{ change: string; changes: Partial<Strategy> }>([
		{ change: "id", changes: { id: "renamed" } },
		{ change: "version", changes: { version: "2" } },
		{ change: "parameter", changes: { parameters: { lookbacks: [2, 4] } } },
		{ change: "interval", changes: { interval: "4h" } },
	])("gives no previous state after a new $change", async ({ changes }) => {
		const { decideAfterDays, marketData } = setUpHistory();
		await decideAfterDays(0);
		marketData.requests.length = 0;
		expect((await decideAfterDays(1, changes))?.state).toBeNull();
		expect(marketData.requests.map(({ count }) => count)).toEqual([720, 720, 720]);
	});

	it("adds the candles of missed days", async () => {
		const { decideAfterDays } = setUpHistory();
		await decideAfterDays(0);
		expect(await decideAfterDays(5)).toEqual({ state: 1, candles: forAll(7, -1) });
		expect(await decideAfterDays(1)).toEqual({ state: 2, candles: forAll(3, 4) });
	});

	it("adds the candles that only a frozen instrument missed", async () => {
		const { decideAfterDays, marketData, clock } = setUpHistory();
		await decideAfterDays(0);
		clock.time += 30 * 60_000;
		marketData.withoutCandle = ["BTC-USDT"];
		await decideAfterDays(1);
		await decideAfterDays(1);
		marketData.withoutCandle = [];
		expect(await decideAfterDays(1)).toEqual({
			state: 3,
			candles: { ...forAll(3, 1), "BTC-USDT": [5, -1] },
		});
	});

	it("requests a long history for an instrument that the state does not cover yet", async () => {
		const { decideAfterDays, marketData, clock } = setUpHistory();
		clock.time += 30 * 60_000;
		marketData.withoutCandle = ["BTC-USDT"];
		await decideAfterDays(0);
		marketData.withoutCandle = [];
		expect(await decideAfterDays(1)).toEqual({
			state: 1,
			candles: { ...forAll(3, -1), "BTC-USDT": [720, -718] },
		});
	});

	it("accepts the shorter history of a recently listed instrument", async () => {
		const { decideAfterDays, marketData } = setUpHistory();
		marketData.listedAt = { "SOL-USDT": DAY_ONE - 9 * DAY_MS };
		expect((await decideAfterDays(0))?.candles).toMatchObject({
			"BTC-USDT": [720, -719],
			"SOL-USDT": [10, -9],
		});
	});

	it("keeps the state through a flatten", async () => {
		const { decideAfterDays, engine } = setUpHistory();
		await decideAfterDays(0);
		engine.requestFlatten("test");
		await engine.continueFlatten();
		expect((await decideAfterDays(1))?.state).toBe(1);
	});

	it.each([
		["more candles than requested", (candles: Array<Candle>) => [...candles, ...candles]],
		[
			"candles out of order",
			(candles: Array<Candle>) => [...candles.slice(1), ...candles.slice(-1)],
		],
		[
			"a candle off the interval grid",
			(candles: Array<Candle>) =>
				candles.map((candle, index) =>
					index === 0 ? { ...candle, openTime: candle.openTime + 1 } : candle,
				),
		],
	])("refuses %s", async (_, corrupt) => {
		const { decideAfterDays, marketData, store } = setUpHistory();
		const getCandles = marketData.getCandles.bind(marketData);
		vi.spyOn(marketData, "getCandles").mockImplementation(async (request) =>
			corrupt(await getCandles(request)),
		);
		await decideAfterDays(0);
		expect(store.cycles.size).toBe(0);
		expect(store.events.at(-1)).toMatchObject({
			type: "decision-postponed",
			data: { errors: { "BTC-USDT": "Error: Invalid candles for BTC-USDT" } },
		});
	});
});

describe("unknown order outcomes", () => {
	it("finds an order whose response was lost, without sending it again", async () => {
		const { engine, exchange, clock, statuses } = setUp();
		exchange.failure = "lost-response";
		await engine.tick();
		expect(statuses()).toEqual(["unknown", "planned", "planned"]);

		exchange.failure = "none";
		clock.time += 60_000;
		await engine.tick();
		expect(statuses()).toEqual(["filled", "filled", "filled"]);
		const ids = exchange.submitted.map((order) => order.clientOrderId);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("waits before it gives up on an order the exchange never received", async () => {
		const { engine, exchange, clock, statuses } = setUp();
		exchange.failure = "lost-request";
		await engine.tick();
		exchange.failure = "none";
		clock.time += 60_000;
		await engine.tick();
		expect(statuses()).toEqual(["unknown", "planned", "planned"]);
		clock.time += 120_000;
		await engine.tick();
		expect(statuses()).toEqual(["rejected", "filled", "filled"]);
	});

	it("recovers an order that was recorded just before a crash", async () => {
		const { engine, createEngine, store, exchange, clock, statuses } = setUp();
		exchange.failure = "lost-response";
		await engine.tick();
		const [order] = store.getOrdersByStatus(["unknown"]);
		if (order) {
			store.saveOrder({ ...order, status: "submitting", reason: null });
		}
		exchange.failure = "none";
		clock.time += 1000;
		await createEngine().tick();
		expect(statuses()).toEqual(["filled", "filled", "filled"]);
	});
});

/** The exchange refuses old quotes, as in the bot. Every target has one long model. */
function setUpBot(risk: TradingAccountConfigInput["risk"] = {}) {
	const model = { targets: new Map(Object.entries(WEIGHTS)) };
	const setup = setUp(
		{
			decide: () => ({
				targets: model.targets,
				longModelCounts: new Map([...model.targets.keys()].map((id) => [id, 1])),
				state: null,
			}),
		},
		risk,
		{ execution: { driftBand: "0.2" } },
		true,
	);
	const { clock, exchange, marketData, createEngine } = setup;
	const failQuotesDuringSubmission = (instrumentId: string) => {
		exchange.onSubmit = (order) => {
			marketData.failingQuoteRequests = order.instrumentId === instrumentId ? 1 : 0;
		};
	};
	const tickAfter = async (ms: number) => {
		clock.time += ms;
		await createEngine().tick();
	};
	const submittedIds = (instrumentId: string) =>
		exchange.submitted
			.filter((order) => order.instrumentId === instrumentId)
			.map(({ clientOrderId }) => clientOrderId);
	return { ...setup, model, failQuotesDuringSubmission, tickAfter, submittedIds };
}

describe("an order that was never sent", () => {
	it("waits alone for its quote and fills once in the next tick, under the same id", async () => {
		const { exchange, statuses, failQuotesDuringSubmission, tickAfter, submittedIds } = setUpBot();
		failQuotesDuringSubmission("BTC-USDT");
		await tickAfter(0);
		expect(statuses()).toEqual(["planned", "filled", "filled"]);

		exchange.onSubmit = () => {};
		await tickAfter(300_000);
		await tickAfter(300_000);
		expect(statuses()).toEqual(["filled", "filled", "filled"]);
		const ids = submittedIds("BTC-USDT");
		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(1);
	});

	it("expires with its plan, and its change trades in the next cycle", async () => {
		const { store, statuses, exchange, failQuotesDuringSubmission, tickAfter } = setUpBot();
		failQuotesDuringSubmission("BTC-USDT");
		await tickAfter(0);
		await tickAfter(3_600_000);
		expect(statuses()).toEqual(["planned", "filled", "filled"]);
		await tickAfter(1);
		expect(statuses()).toEqual(["expired", "filled", "filled"]);
		expect(store.getExecutedCounts()).toEqual({ "ETH-USDT": 1, "SOL-USDT": 1 });

		exchange.onSubmit = () => {};
		await tickAfter(DAY_MS);
		expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 1, "ETH-USDT": 1, "SOL-USDT": 1 });
	});

	it.each(["withOldQuote", "withoutQuote"] as const)(
		"does not sell until the quote is fresh (%s)",
		async (problem) => {
			const { model, marketData, exchange, statuses, tickAfter } = setUpBot();
			await tickAfter(0);
			model.targets = new Map([["SOL-USDT", 0.15]]);
			marketData[problem] = ["BTC-USDT"];
			await tickAfter(DAY_MS + WAIT_MS);
			expect(statuses().slice(3)).toEqual(["planned", "filled"]);
			expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual([
				"BTC-USDT",
				"SOL-USDT",
			]);

			marketData[problem] = [];
			await tickAfter(300_000);
			expect(statuses().slice(3)).toEqual(["filled", "filled"]);
			expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual(["SOL-USDT"]);
		},
	);

	it("never fills a waiting flatten order after the release of the kill switch", async () => {
		const { engine, exchange, store, failQuotesDuringSubmission, tickAfter } = setUpBot();
		await tickAfter(0);
		failQuotesDuringSubmission("BTC-USDT");
		engine.requestFlatten("test");
		await engine.continueFlatten();
		const [waiting] = store.getOrdersByStatus(["planned"]);
		expect(waiting?.instrumentId).toBe("BTC-USDT");

		engine.releaseKillSwitch("test");
		expect(store.getOrdersByStatus(["planned"])).toEqual([]);
		expect(store.events.at(-1)).toMatchObject({
			type: "order-updated",
			data: { clientOrderId: waiting?.clientOrderId, status: "expired" },
		});
		exchange.onSubmit = () => {};
		await tickAfter(300_000);
		expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual(["BTC-USDT"]);
	});
});

describe("stale data", () => {
	it("holds orders back while quotes are stale and drops them when the plan is old", async () => {
		const { engine, marketData, exchange, clock, statuses } = setUp();
		marketData.quoteDelayMs = 60_000;
		clock.time += WAIT_MS;
		await engine.tick();
		expect(statuses()).toEqual(["planned", "planned", "planned"]);
		clock.time += 3_600_001;
		marketData.quoteDelayMs = 0;
		await engine.tick();
		expect(statuses()).toEqual(["expired", "expired", "expired"]);
		expect(exchange.submitted).toEqual([]);
	});
});

describe("daily loss limit", () => {
	it("blocks opening orders until the next UTC day", async () => {
		const { engine, marketData, clock, store, statuses } = setUp({ interval: "4h" });
		await engine.tick();
		marketData.priceFactor = 0.85;
		clock.time += 4 * 3_600_000;
		await engine.tick();
		expect(store.getRiskDay()?.lossLimitHit).toBe(true);
		expect(store.events.filter((event) => event.type === "daily-loss-limit-hit")).toHaveLength(1);

		expect(statuses()).toContain("blocked");
		expect(statuses()).not.toContain("planned");

		clock.time += DAY_MS;
		await engine.tick();
		expect(store.getRiskDay()?.lossLimitHit).toBe(false);
	});
});

describe("kill switch", () => {
	it("stops the remaining orders of a tick in progress", async () => {
		const { engine, exchange, statuses } = setUp();
		exchange.onSubmit = () => {
			engine.engageKillSwitch("test");
		};
		await engine.tick();
		expect(statuses()).toEqual(["filled", "blocked", "blocked"]);
	});

	it("cancels opening orders and keeps protective ones", async () => {
		const { engine, exchange } = setUp();
		const report = {
			instrumentId: "BTC-USDT",
			status: "open" as const,
			filledQuantity: new Decimal(0),
			averagePrice: null,
			fee: new Decimal(0),
			reason: null,
		};
		exchange.openOrders = [
			{ ...report, clientOrderId: "opening", reduceOnly: false },
			{ ...report, clientOrderId: "protective", reduceOnly: true },
		];
		await engine.cancelOpeningOrders();
		expect(exchange.canceled).toEqual(["opening"]);
	});

	it("flattens every position and does not reopen on the next candle", async () => {
		const { engine, exchange, clock } = setUp();
		await engine.tick();
		engine.requestFlatten("test");
		await engine.continueFlatten();
		expect((await exchange.getSnapshot()).positions.size).toBe(0);

		clock.time += DAY_MS;
		await engine.tick();
		expect((await exchange.getSnapshot()).positions.size).toBe(0);

		engine.releaseKillSwitch("test");
		clock.time += DAY_MS;
		await engine.tick();
		expect((await exchange.getSnapshot()).positions.size).toBe(3);
	});
});

/**
 * One coin bought at a price of 100 without costs, with all of the 10,000. Every reading sets
 * its price and runs one tick, which decides nothing until the next UTC day.
 */
async function setUpDrawdown(targets: Record<string, number> = { "BTC-USDT": 1 }) {
	const model = { targets };
	const setup = setUp(
		{ decide: () => ({ targets: new Map(Object.entries(model.targets)), state: null }) },
		{ maxPositionWeight: "1", maxDailyLoss: "1", maxUnpricedWeight: "1" },
		{
			execution: { cashBuffer: "0", minTradeWeight: "0" },
			paper: { initialCash: "10000", feeRate: "0", slippageRate: "0" },
		},
	);
	const { marketData, clock, store, createEngine } = setup;
	marketData.fixedPrice = 100;
	await setup.engine.tick();
	const read = async (...prices: Array<number>) => {
		for (const price of prices) {
			marketData.fixedPrice = price;
			clock.time += 300_000;
			await createEngine().tick();
		}
	};
	const isStopped = () => store.getKillSwitch().engaged;
	const peak = () => store.getDrawdown()?.peakEquity;
	const eventCount = (type: string) => store.events.filter((event) => event.type === type).length;
	return { ...setup, model, read, isStopped, peak, eventCount };
}

function openOrder(clientOrderId: string, reduceOnly = false): OrderReport {
	return {
		clientOrderId,
		instrumentId: "BTC-USDT",
		reduceOnly,
		status: "open",
		filledQuantity: new Decimal(0),
		averagePrice: null,
		fee: new Decimal(0),
		reason: null,
	};
}

describe("drawdown limit", () => {
	it("engages the kill switch at the second reading in a row exactly 20% below the peak", async () => {
		const { read, isStopped, store, eventCount } = await setUpDrawdown();
		await read(80.01, 80.01, 80);
		expect(isStopped()).toBe(false);
		await read(80);
		expect(store.getKillSwitch()).toMatchObject({ engaged: true, reason: "drawdown-limit" });
		expect(store.getDrawdown()).toMatchObject({ peakEquity: "10000", limitHit: true });
		await read(70, 120, 120);
		expect(isStopped()).toBe(true);
		expect(eventCount("drawdown-limit-hit")).toBe(1);
		expect(eventCount("kill-switch-engaged")).toBe(1);
	});

	it("ignores one bad reading, low or high", async () => {
		const { read, isStopped, peak } = await setUpDrawdown();
		await read(10, 100, 10, 100);
		expect(isStopped()).toBe(false);
		await read(1000, 100, 1000, 100, 100);
		expect(isStopped()).toBe(false);
		expect(peak()).toBe("10000");
		await read(110, 120);
		expect(peak()).toBe("11000");
	});

	it("counts one reading per tick, however many orders the tick submits", async () => {
		const { read, model, clock, isStopped, exchange } = await setUpDrawdown();
		model.targets = { "BTC-USDT": 0.3, "ETH-USDT": 0.3, "SOL-USDT": 0.3 };
		clock.time += DAY_MS;
		await read(50);
		expect(exchange.submitted).toHaveLength(4);
		expect(isStopped()).toBe(false);
	});

	it("blocks the opening orders of the tick that finds the breach, while its reducing orders fill", async () => {
		const { read, model, clock, store, exchange } = await setUpDrawdown();
		await read(80);
		model.targets = { "BTC-USDT": 0.5, "ETH-USDT": 0.4 };
		exchange.openOrders = [openOrder("resting")];
		clock.time += DAY_MS;
		await read(80);
		expect([...store.orders.values()].map(({ side, status }) => `${side} ${status}`)).toEqual([
			"buy filled",
			"sell filled",
			"buy blocked",
		]);
		expect(exchange.canceled).toEqual(["resting"]);
		await read(100, 100);
		expect(exchange.canceled).toEqual(["resting", "resting", "resting"]);
	});

	it("cancels resting opening orders while the kill switch is engaged and quotes fail", async () => {
		const { read, exchange, engine, marketData } = await setUpDrawdown();
		exchange.openOrders = [openOrder("resting")];
		engine.engageKillSwitch("test");
		vi.spyOn(marketData, "getQuotes").mockRejectedValue(new Error("timeout"));
		await expect(read(100)).rejects.toThrow("timeout");
		expect(exchange.canceled).toEqual(["resting"]);
	});

	it.each(["withoutQuote", "withOldQuote"] as const)(
		"does not count one bad quote again while there is no newer one (%s)",
		async (problem) => {
			const { read, marketData, isStopped } = await setUpDrawdown();
			await read(10);
			marketData[problem] = ["BTC-USDT"];
			await read(10, 10, 10);
			expect(isStopped()).toBe(false);
			marketData[problem] = [];
			await read(10);
			expect(isStopped()).toBe(false);
			await read(10);
			expect(isStopped()).toBe(true);
		},
	);

	it("does not raise the peak when a quote arrives only after the account was valued", async () => {
		const { read, marketData, peak } = await setUpDrawdown();
		await read(200);
		const getQuotes = marketData.getQuotes.bind(marketData);
		vi.spyOn(marketData, "getQuotes")
			.mockResolvedValueOnce([])
			.mockImplementation(async (ids) => getQuotes(ids));
		await read(200);
		expect(peak()).toBe("10000");
	});

	it("cancels resting opening orders in every tick while the kill switch is engaged", async () => {
		const { read, exchange, engine } = await setUpDrawdown();
		exchange.openOrders = [openOrder("resting"), openOrder("protective", true)];
		await read(100);
		expect(exchange.canceled).toEqual([]);
		engine.engageKillSwitch("test");
		await read(100, 100);
		expect(exchange.canceled).toEqual(["resting", "resting"]);
	});

	it("still fills reducing orders and cancels the other orders when one cancellation fails", async () => {
		const { read, model, clock, exchange, engine, statuses, eventCount } = await setUpDrawdown();
		exchange.openOrders = [openOrder("stuck"), openOrder("resting")];
		const cancelOrder = exchange.cancelOrder.bind(exchange);
		vi.spyOn(exchange, "cancelOrder").mockImplementation(async (instrumentId, id) => {
			if (id === "stuck") {
				throw new Error("timeout");
			}
			await cancelOrder(instrumentId, id);
		});
		engine.engageKillSwitch("test");
		model.targets = {};
		clock.time += DAY_MS;
		await read(100);
		expect(exchange.canceled).toEqual(["resting"]);
		expect(statuses()).toEqual(["filled", "filled"]);
		expect(eventCount("cancel-opening-orders-failed")).toBe(1);
		await expect(engine.cancelOpeningOrders()).rejects.toThrow("timeout");
	});

	it("starts from a new peak after the release of a breach", async () => {
		const { read, engine, isStopped, store, peak, exchange } = await setUpDrawdown();
		await read(80, 80);
		engine.releaseKillSwitch("test");
		expect(isStopped()).toBe(false);
		expect(store.getDrawdown()).toBeNull();
		await read(70);
		expect(peak()).toBe("7000");
		await read(56.01, 56.01, 56);
		expect(isStopped()).toBe(false);
		await read(56);
		expect(isStopped()).toBe(true);
		expect(exchange.submitted).toHaveLength(1);
	});

	it("keeps the peak after the release of a manual stop", async () => {
		const { read, engine, isStopped, peak } = await setUpDrawdown();
		engine.engageKillSwitch("test");
		await read(85);
		engine.releaseKillSwitch("test");
		expect(peak()).toBe("10000");
		await read(80, 80);
		expect(isStopped()).toBe(true);
	});

	it("remembers a breach during a manual stop", async () => {
		const { read, engine, store, peak } = await setUpDrawdown();
		engine.engageKillSwitch("manual");
		await read(80, 80, 90);
		expect(store.getKillSwitch()).toMatchObject({ engaged: true, reason: "manual" });
		expect(store.getDrawdown()?.limitHit).toBe(true);
		engine.releaseKillSwitch("test");
		await read(90);
		expect(peak()).toBe("9000");
	});

	it("engages the switch again when a breach was released without clearing it", async () => {
		const { read, store, isStopped, eventCount } = await setUpDrawdown();
		await read(80, 80);
		store.setKillSwitch({ engaged: false, reason: "older version", changedAt: null });
		await read(80);
		expect(isStopped()).toBe(true);
		expect(eventCount("drawdown-limit-hit")).toBe(1);
	});

	it.each(["withoutQuote", "withOldQuote"] as const)(
		"never raises the peak while a holding is valued at its last price (%s)",
		async (problem) => {
			const { read, marketData, peak, isStopped } = await setUpDrawdown({
				"BTC-USDT": 0.5,
				"ETH-USDT": 0.5,
			});
			marketData[problem] = ["ETH-USDT"];
			await read(200, 200, 200);
			expect(peak()).toBe("10000");
			marketData[problem] = [];
			await read(200);
			expect(peak()).toBe("10000");
			await read(200);
			expect(peak()).toBe("20000");
			marketData[problem] = ["ETH-USDT"];
			await read(20, 20);
			expect(isStopped()).toBe(true);
		},
	);

	it("takes no first peak while a holding is valued at its last price", async () => {
		const { read, marketData, store, engine, peak } = await setUpDrawdown();
		await read(80, 80);
		engine.releaseKillSwitch("test");
		marketData.withoutQuote = ["BTC-USDT"];
		await read(80);
		expect(store.getDrawdown()).toBeNull();
		marketData.withoutQuote = [];
		await read(75);
		expect(peak()).toBe("7500");
	});
});

describe("a missing newest candle", () => {
	const NEXT_DECISION = START + DAY_MS;
	const NEXT_DEADLINE = NEXT_DECISION + WAIT_MS;

	it("freezes only that instrument, while an instrument without a target is closed", async () => {
		let targets = new Map(Object.entries(WEIGHTS));
		const inputs: Array<StrategyInput> = [];
		const { engine, marketData, exchange, store, clock } = setUp({
			decide: (input) => {
				inputs.push(input);
				return { targets, state: inputs.length };
			},
		});
		await engine.tick();
		const before = (await exchange.getSnapshot()).positions;

		targets = new Map([["SOL-USDT", 0.05]]);
		marketData.withoutCandle = ["BTC-USDT"];
		clock.time = NEXT_DEADLINE;
		await engine.tick();
		clock.time += 300_000;
		await engine.tick();

		const { positions } = await exchange.getSnapshot();
		expect([...positions.keys()]).toEqual(["BTC-USDT", "SOL-USDT"]);
		expect(positions.get("BTC-USDT")).toEqual(before.get("BTC-USDT"));
		expect(
			exchange.submitted.slice(3).map(({ side, instrumentId }) => `${side} ${instrumentId}`),
		).toEqual(["sell ETH-USDT", "sell SOL-USDT"]);
		expect(store.events.filter(({ type }) => type === "instrument-frozen")).toEqual([
			{
				time: NEXT_DEADLINE,
				type: "instrument-frozen",
				data: { cycleId: store.getLatestCycle()?.id, instrumentId: "BTC-USDT" },
			},
		]);
		expect(inputs).toHaveLength(2);
		expect(inputs[1]).toMatchObject({ universe: Object.keys(WEIGHTS), state: 1 });
		expect([...(inputs[1]?.candles.keys() ?? [])]).toEqual(["ETH-USDT", "SOL-USDT"]);
	});

	it("ignores the target of a frozen instrument", async () => {
		const { engine, marketData, exchange, store, clock } = setUp();
		marketData.withoutCandle = ["BTC-USDT"];
		clock.time = Date.UTC(2026, 0, 2, 0, 35);
		await engine.tick();
		expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual(["ETH-USDT", "SOL-USDT"]);
		expect(store.getLatestCycle()?.targets).toEqual({ "ETH-USDT": 0.15, "SOL-USDT": 0.15 });
	});

	it("waits until 00:35 UTC and decides all instruments when the candle arrives by then", async () => {
		const { engine, marketData, store, clock, statuses } = setUp();
		marketData.withoutCandle = ["BTC-USDT"];
		await engine.tick();
		clock.time = Date.UTC(2026, 0, 2, 0, 35) - 1;
		await engine.tick();
		expect(store.cycles.size).toBe(0);

		marketData.withoutCandle = [];
		await engine.tick();
		expect(store.cycles.size).toBe(1);
		expect(statuses()).toEqual(["filled", "filled", "filled"]);
		expect(store.events.some(({ type }) => type === "instrument-frozen")).toBe(false);
	});

	it("decides nothing while more than half of the universe is missing", async () => {
		const { engine, marketData, store, clock, statuses } = setUp();
		marketData.withoutCandle = ["BTC-USDT", "ETH-USDT"];
		clock.time = START + 6 * 3_600_000;
		await engine.tick();
		expect(store.cycles.size).toBe(0);
		expect(store.events.map(({ type, data }) => ({ type, data }))).toEqual([
			{
				type: "decision-postponed",
				data: { candleOpenTime: Date.UTC(2026, 0, 1), missing: ["BTC-USDT", "ETH-USDT"] },
			},
		]);

		marketData.withoutCandle = [];
		clock.time += 300_000;
		await engine.tick();
		expect(statuses()).toEqual(["filled", "filled", "filled"]);
	});

	it("still decides when exactly half of the universe is missing", async () => {
		const { engine, marketData, store, clock } = setUp({
			universe: { kind: "fixed", instrumentIds: ["BTC-USDT", "ETH-USDT"] },
			decide: () => ({ targets: new Map([["ETH-USDT", 0.1]]), state: null }),
		});
		marketData.withoutCandle = ["BTC-USDT"];
		clock.time = Date.UTC(2026, 0, 2, 0, 35);
		await engine.tick();
		expect(store.cycles.size).toBe(1);
	});
});

/** Holds all three coins since the day before. From now on only SOL stays a target. */
async function setUpHolding(
	execution: TradingAccountConfigInput["execution"] = {},
	universe = Object.keys(WEIGHTS),
) {
	const model = { targets: new Map(Object.entries(WEIGHTS)), universe };
	const setup = setUp(
		{ decide: () => ({ targets: model.targets, state: null }) },
		{},
		{
			execution,
		},
	);
	await setup.engine.tick();
	model.targets = new Map([["SOL-USDT", 0.15]]);
	const tickAt = async (time: number) => {
		setup.clock.time = time;
		await setup.createEngine({ universe: { kind: "fixed", instrumentIds: model.universe } }).tick();
	};
	const held = async () => [...(await setup.exchange.getSnapshot()).positions.keys()];
	const eventsOf = (type: string) => setup.store.events.filter((event) => event.type === type);
	return { ...setup, tickAt, held, eventsOf };
}

describe("waiting for late data", () => {
	const MIDNIGHT = Date.UTC(2026, 0, 3);
	const minutes = (count: number) => MIDNIGHT + count * 60_000;

	it("freezes a coin whose candle request fails after 00:35, while another one exits", async () => {
		const { marketData, store, tickAt, held, eventsOf } = await setUpHolding();
		marketData.withFailingCandles = ["BTC-USDT"];
		await tickAt(minutes(5));
		await tickAt(minutes(35) - 1);
		expect(store.cycles.size).toBe(1);

		await tickAt(minutes(35));
		expect(store.cycles.size).toBe(2);
		expect(await held()).toEqual(["BTC-USDT", "SOL-USDT"]);
		expect(eventsOf("instrument-frozen").map(({ data }) => data)).toEqual([
			{
				cycleId: store.getLatestCycle()?.id,
				instrumentId: "BTC-USDT",
				error: "Error: candles unavailable",
			},
		]);
	});

	it.each(["withoutQuote", "withOldQuote", "withoutBid"] as const)(
		"waits for the quote of a coin of the universe until 00:35, and not beyond (%s)",
		async (problem) => {
			const { marketData, store, tickAt, held } = await setUpHolding();
			marketData[problem] = ["BTC-USDT"];
			await tickAt(minutes(5));
			await tickAt(minutes(35) - 1);
			expect(store.cycles.size).toBe(1);
			expect(await held()).toHaveLength(3);

			await tickAt(minutes(35));
			expect(store.cycles.size).toBe(2);
			expect(await held()).not.toContain("ETH-USDT");
		},
	);

	it("waits for the quote of a held coin outside the universe", async () => {
		const { marketData, store, tickAt, held } = await setUpHolding({}, ["SOL-USDT"]);
		marketData.withoutQuote = ["BTC-USDT"];
		await tickAt(minutes(5));
		expect(store.cycles.size).toBe(1);

		marketData.withoutQuote = [];
		await tickAt(minutes(10));
		expect(store.cycles.size).toBe(2);
		expect(await held()).toEqual(["SOL-USDT"]);
	});

	it("does not wait for a coin that is not live", async () => {
		const { marketData, store, tickAt, held } = await setUpHolding();
		marketData.notLive = ["BTC-USDT"];
		marketData.withoutCandle = ["BTC-USDT"];
		marketData.withoutQuote = ["BTC-USDT"];
		await tickAt(minutes(5));
		expect(store.cycles.size).toBe(2);
		expect(await held()).toEqual(["BTC-USDT", "SOL-USDT"]);
	});

	it("records one event per postponed decision, also after a restart", async () => {
		const { marketData, tickAt, eventsOf } = await setUpHolding();
		marketData.withFailingCandles = ["BTC-USDT"];
		marketData.withoutQuote = ["ETH-USDT"];
		await tickAt(minutes(5));
		await tickAt(minutes(10));
		marketData.withFailingCandles = ["BTC-USDT", "ETH-USDT"];
		await tickAt(minutes(35));
		await tickAt(minutes(40));
		const first = {
			time: minutes(5),
			type: "decision-postponed",
			data: {
				candleOpenTime: MIDNIGHT - DAY_MS,
				missing: ["BTC-USDT"],
				withoutFreshQuote: ["ETH-USDT"],
				errors: { "BTC-USDT": "Error: candles unavailable" },
			},
		};
		expect(eventsOf("decision-postponed")).toEqual([first]);

		await tickAt(minutes(40) + DAY_MS);
		expect(eventsOf("decision-postponed").map(({ time }) => time)).toEqual([
			minutes(5),
			minutes(40) + DAY_MS,
		]);
	});

	it("decides nothing before the earliest decision time, not even the candle before", async () => {
		const { store, tickAt } = await setUpHolding({ earliestDecisionMs: 300_000 });
		await tickAt(MIDNIGHT + DAY_MS + 2 * 60_000);
		expect(store.cycles.size).toBe(1);

		await tickAt(MIDNIGHT + DAY_MS + 5 * 60_000);
		expect(store.cycles.size).toBe(2);
		expect(store.getLatestCycle()?.candleOpenTime).toBe(MIDNIGHT);
	});
});

describe("a missing quote", () => {
	it("values a held instrument at its last price and lets another instrument exit", async () => {
		let targets = new Map(Object.entries(WEIGHTS));
		const { engine, createEngine, marketData, exchange, store, clock } = setUp({
			decide: () => ({ targets, state: null }),
		});
		await engine.tick();
		const lastPrice = store.getLastPrices()["BTC-USDT"];
		expect(lastPrice?.timestamp).toBe(START);

		marketData.withoutQuote = ["BTC-USDT"];
		targets = new Map([["BTC-USDT", 0.15]]);
		clock.time += DAY_MS + WAIT_MS;
		await createEngine().tick();
		const { equity, positions } = await exchange.getSnapshot();
		expect([...positions.keys()]).toEqual(["BTC-USDT"]);
		expect(equity.gt(9500)).toBe(true);
		expect(store.getRiskDay()?.lossLimitHit).toBe(false);
		expect(store.getLastPrices()["BTC-USDT"]).toEqual(lastPrice);
	});

	it("does not stop a flatten from closing the other instruments", async () => {
		const { engine, marketData, exchange, statuses } = setUp();
		await engine.tick();
		marketData.withoutQuote = ["BTC-USDT"];
		engine.requestFlatten("test");
		await engine.continueFlatten();
		expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual(["BTC-USDT"]);
		expect(statuses().slice(3)).toEqual(["filled", "filled"]);
	});

	it("forgets the price of an instrument that is neither held nor in the universe", async () => {
		const { engine, store } = setUp();
		store.setLastPrices({ "OLD-USDT": { price: "1", timestamp: 0 } });
		await engine.tick();
		expect(Object.keys(store.getLastPrices())).toEqual(Object.keys(WEIGHTS));
	});
});

describe("a quote above the maximum spread", () => {
	const SOL = "SOL-USDT";
	const AT_LIMIT: [string, string] = ["99", "101"];
	const WIDE: [string, string] = ["99", "101.01"];
	const risk = { maxSpread: "0.02", maxUnpricedWeight: "1" };

	/** Holds SOL, bought at a spread of exactly 2%. */
	async function setUpHoldingSol() {
		const setup = setUpBot(risk);
		const { model, marketData, tickAfter } = setup;
		model.targets = new Map([[SOL, 0.15]]);
		marketData.fixedQuotes = { [SOL]: AT_LIMIT };
		await tickAfter(0);
		const held = async () => [...(await setup.exchange.getSnapshot()).positions.keys()];
		return { ...setup, held };
	}

	it("postpones a decision until 00:35, and then leaves the buy pending for the next cycle", async () => {
		const { model, marketData, store, statuses, tickAfter } = setUpBot(risk);
		model.targets = new Map([
			["BTC-USDT", 0.15],
			[SOL, 0.15],
		]);
		marketData.fixedQuotes = { [SOL]: WIDE };
		await tickAfter(0);
		await tickAfter(WAIT_MS - 1);
		expect(store.cycles.size).toBe(0);
		expect(store.events.find(({ type }) => type === "decision-postponed")?.data).toMatchObject({
			withoutFreshQuote: [SOL],
		});

		await tickAfter(1);
		expect(statuses()).toEqual(["filled"]);
		expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 1 });

		marketData.fixedQuotes = { [SOL]: AT_LIMIT };
		await tickAfter(DAY_MS);
		expect(statuses()).toEqual(["filled", "filled"]);
		expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 1, [SOL]: 1 });
	});

	it("holds back a planned buy until the spread is at the limit again", async () => {
		const { model, marketData, exchange, statuses, tickAfter } = setUpBot(risk);
		model.targets = new Map([
			["BTC-USDT", 0.15],
			[SOL, 0.15],
		]);
		marketData.fixedQuotes = { [SOL]: AT_LIMIT };
		exchange.onSubmit = () => {
			marketData.fixedQuotes = { [SOL]: WIDE };
		};
		await tickAfter(0);
		expect(statuses()).toEqual(["filled", "planned"]);

		exchange.onSubmit = () => {};
		marketData.fixedQuotes = { [SOL]: AT_LIMIT };
		await tickAfter(300_000);
		expect(statuses()).toEqual(["filled", "filled"]);
	});

	it("keeps the position at its last price, also for the drawdown limit", async () => {
		const { marketData, exchange, store, tickAfter } = await setUpHoldingSol();
		const lastPrice = store.getLastPrices()[SOL];
		expect(lastPrice?.price).toBe("100");
		const { equity } = await exchange.getSnapshot();

		marketData.fixedQuotes = { [SOL]: ["10", "190"] };
		await tickAfter(300_000);
		marketData.fixedQuotes = { [SOL]: ["10", "20"] };
		await tickAfter(300_000);
		expect((await exchange.getSnapshot()).equity.toString()).toBe(equity.toString());
		expect(store.getLastPrices()[SOL]).toEqual(lastPrice);
		expect(store.getDrawdown()).toMatchObject({
			lastEquity: equity.toString(),
			lastFullyPriced: false,
			quotedPrices: { [SOL]: ["100", "100"] },
		});
	});

	it("still fills a sale and a flatten", async () => {
		const exit = await setUpHoldingSol();
		exit.model.targets = new Map();
		exit.marketData.fixedQuotes = { [SOL]: WIDE };
		await exit.tickAfter(DAY_MS + WAIT_MS);
		expect(await exit.held()).toEqual([]);

		const flatten = await setUpHoldingSol();
		flatten.marketData.fixedQuotes = { [SOL]: WIDE };
		flatten.engine.requestFlatten("test");
		await flatten.engine.continueFlatten();
		expect(await flatten.held()).toEqual([]);
	});

	it("does not end a flatten by making a position look like dust", async () => {
		const { engine, marketData, store, held, tickAfter } = await setUpHoldingSol();
		marketData.fixedQuotes = { [SOL]: ["0.01", "0.05"] };
		engine.requestFlatten("test");
		await tickAfter(300_000);
		expect(await held()).toEqual([SOL]);
		expect(store.getKillSwitch().flatten).toBeDefined();

		marketData.fixedQuotes = { [SOL]: AT_LIMIT };
		await tickAfter(300_000);
		expect(await held()).toEqual([]);
		expect(store.getKillSwitch().flatten).toBeUndefined();
	});

	it.each<[string, (marketData: TestMarketData) => void]>([
		["old", (marketData) => (marketData.withOldQuote = [SOL])],
		["crossed", (marketData) => (marketData.fixedQuotes = { [SOL]: ["101", "99"] })],
	])("does not let a sale fill when it is %s", async (_name, breakQuote) => {
		const { model, marketData, held, tickAfter } = await setUpHoldingSol();
		model.targets = new Map();
		marketData.fixedQuotes = { [SOL]: WIDE };
		breakQuote(marketData);
		await tickAfter(DAY_MS + WAIT_MS);
		expect(await held()).toEqual([SOL]);
	});

	it("counts the proceeds of a sale at it as cash for other buys", async () => {
		const setup = setUpShortOfCash({ feeRate: "0", slippageRate: "0" }, "0.02");
		const { decideNextDay, marketData, exchange, clock } = setup;
		clock.time += WAIT_MS;
		await decideNextDay({ [SOL]: 1 });
		marketData.fixedPrice = null;
		marketData.fixedQuotes = { [SOL]: ["98", "102"], "ETH-USDT": ["100", "100"] };
		await decideNextDay({ "ETH-USDT": 1 });
		const { cash, positions } = await exchange.getSnapshot();
		expect([...positions].map(([id, quantity]) => `${id} ${quantity}`)).toEqual(["ETH-USDT 0.98"]);
		expect(cash.toString()).toBe("0");
	});
});

async function openWhileUnpriced(
	maxUnpricedWeight: string | undefined,
	breakQuote: (marketData: TestMarketData) => void,
	forgetPrice = false,
) {
	let targets = new Map([["BTC-USDT", 0.15]]);
	const setup = setUp(
		{ decide: () => ({ targets, state: null }) },
		maxUnpricedWeight === undefined ? {} : { maxUnpricedWeight },
	);
	const { engine, createEngine, marketData, exchange, store, clock } = setup;
	await engine.tick();
	const lastPrice = store.getLastPrices()["BTC-USDT"];
	breakQuote(marketData);
	if (forgetPrice) {
		const snapshot = await exchange.getSnapshot();
		vi.spyOn(exchange, "getSnapshot").mockResolvedValue(snapshot);
		store.setLastPrices({});
	}
	targets = new Map([
		["BTC-USDT", 0.15],
		["ETH-USDT", 0.15],
	]);
	clock.time += DAY_MS + WAIT_MS;
	await createEngine().tick();
	return { ...setup, lastPrice, latest: exchange.submitted.at(-1)?.instrumentId };
}

const dropQuote = (marketData: TestMarketData) => {
	marketData.withoutQuote = ["BTC-USDT"];
};

const dropBid = (marketData: TestMarketData) => {
	marketData.withoutBid = ["BTC-USDT"];
};

describe("the maximum unpriced weight", () => {
	it("lets another instrument open while the holding without a quote is below it", async () => {
		const { latest, statuses } = await openWhileUnpriced("0.2", dropQuote);
		expect(latest).toBe("ETH-USDT");
		expect(statuses()).toEqual(["filled", "filled"]);
	});

	it.each([
		["the holding is above it", "0.1", false],
		["it is left at its default", undefined, false],
		["the holding has no stored price", "1", true],
	])("holds every opening order back while %s", async (_name, limit, forgetPrice) => {
		const { statuses } = await openWhileUnpriced(limit, dropQuote, forgetPrice);
		expect(statuses()).toEqual(["filled", "planned"]);
	});

	it("keeps the last price when a quote has lost its bid", async () => {
		const { store, lastPrice, statuses } = await openWhileUnpriced("0.1", dropBid);
		expect(store.getLastPrices()["BTC-USDT"]).toEqual(lastPrice);
		expect(statuses()).toEqual(["filled", "planned"]);
	});
});

describe("an opening order without a quote", () => {
	it("is left out of the plan instead of being sized at an old price", async () => {
		const { engine, marketData, exchange, store, clock } = setUp();
		store.setLastPrices({ "BTC-USDT": { price: "100000", timestamp: 0 } });
		marketData.withoutQuote = ["BTC-USDT"];
		clock.time += WAIT_MS;
		await engine.tick();
		marketData.withoutQuote = [];
		clock.time += 300_000;
		await engine.tick();
		expect(exchange.submitted.map(({ instrumentId }) => instrumentId)).toEqual([
			"ETH-USDT",
			"SOL-USDT",
		]);
	});
});

const COIN = "SOL-USDT";

/**
 * One coin at a constant price of 100 without costs, and a 20% band. Each long model is worth
 * 1% of 10,000, which is exactly 1 coin.
 */
function setUpCounts(otherInstruments: Array<string> = []) {
	const model = { count: 0, weightPerModel: 0.01 };
	const setup = setUp(
		{
			universe: { kind: "fixed", instrumentIds: [COIN, ...otherInstruments] },
			decide: () => ({
				targets: new Map(model.count === 0 ? [] : [[COIN, model.count * model.weightPerModel]]),
				longModelCounts: new Map([[COIN, model.count]]),
				state: null,
			}),
		},
		{},
		{
			execution: { cashBuffer: "0", minTradeWeight: "0", driftBand: "0.2" },
			paper: { initialCash: "10000", feeRate: "0", slippageRate: "0" },
		},
	);
	setup.marketData.fixedPrice = 100;
	const { clock, exchange, store, createEngine, marketData } = setup;
	const setMinimum = (minimum: Partial<Pick<Instrument, "minNotional" | "minQuantity">>) => {
		const getInstruments = SyntheticMarketData.prototype.getInstruments.bind(marketData);
		vi.spyOn(marketData, "getInstruments").mockImplementation(async (ids) =>
			(await getInstruments(ids)).map((instrument) => ({
				...instrument,
				...minimum,
			})),
		);
	};
	const decideNextDay = async (count: number) => {
		model.count = count;
		clock.time += DAY_MS;
		await createEngine().tick();
	};
	const trades = () => exchange.submitted.map(({ side, quantity }) => `${side} ${quantity}`);
	const position = async () =>
		(await exchange.getSnapshot()).positions.get(COIN)?.toString() ?? "0";
	const executedCount = () => store.getExecutedCounts()[COIN] ?? 0;
	return { ...setup, model, setMinimum, decideNextDay, trades, position, executedCount };
}

describe("a change in the number of long models", () => {
	it("trades at once, although the gap is exactly the band", async () => {
		const { decideNextDay, trades, executedCount } = setUpCounts();
		await decideNextDay(6);
		expect(executedCount()).toBe(6);
		await decideNextDay(5);
		expect(trades()).toEqual(["buy 6", "sell 1"]);
		expect(executedCount()).toBe(5);
	});

	it("leaves drift alone up to the band and trades it above", async () => {
		const { model, decideNextDay, trades } = setUpCounts();
		await decideNextDay(6);
		model.weightPerModel = 0.05 / 6;
		await decideNextDay(6);
		expect(trades()).toEqual(["buy 6"]);
		model.weightPerModel = 0.049 / 6;
		await decideNextDay(6);
		expect(trades()).toHaveLength(2);
	});

	it("stays pending after a blocked order and trades to the later target", async () => {
		const { engine, model, decideNextDay, trades, statuses, executedCount } = setUpCounts();
		await decideNextDay(6);
		engine.engageKillSwitch("test");
		await decideNextDay(7);
		expect(statuses()).toEqual(["filled", "blocked"]);
		expect(executedCount()).toBe(6);
		engine.releaseKillSwitch("test");
		model.weightPerModel = 0.0095;
		await decideNextDay(7);
		expect(trades()).toEqual(["buy 6", "buy 0.65"]);
		expect(executedCount()).toBe(7);
	});

	it("stays pending after an expired order", async () => {
		const { createEngine, marketData, clock, decideNextDay, trades, statuses, executedCount } =
			setUpCounts();
		clock.time += WAIT_MS;
		await decideNextDay(6);
		marketData.quoteDelayMs = 60_000;
		await decideNextDay(7);
		marketData.quoteDelayMs = 0;
		clock.time += 3_600_001;
		await createEngine().tick();
		expect(statuses()).toEqual(["filled", "expired"]);
		expect(executedCount()).toBe(6);
		await decideNextDay(7);
		expect(trades()).toEqual(["buy 6", "buy 1"]);
		expect(executedCount()).toBe(7);
	});

	it("stays pending after a partial fill", async () => {
		const { exchange, decideNextDay, trades, position, executedCount } = setUpCounts();
		await decideNextDay(8);
		exchange.partialFill = "0.4";
		await decideNextDay(9);
		expect(executedCount()).toBe(8);
		exchange.partialFill = null;
		await decideNextDay(9);
		expect(trades()).toEqual(["buy 8", "buy 1", "buy 0.6"]);
		expect(await position()).toBe("9");
		expect(executedCount()).toBe(9);
	});

	it.each([
		["value", { minNotional: new Decimal(150) }],
		["quantity", { minQuantity: new Decimal("1.5") }],
	])("stays pending while the change is below the minimum %s", async (_name, minimum) => {
		const { setMinimum, decideNextDay, trades, executedCount, store } = setUpCounts();
		setMinimum(minimum);
		await decideNextDay(9);
		await decideNextDay(10);
		expect(trades()).toEqual(["buy 9"]);
		expect(executedCount()).toBe(9);
		await decideNextDay(11);
		expect(trades()).toEqual(["buy 9", "buy 2"]);
		expect(executedCount()).toBe(11);
		expect(
			store.events
				.filter(({ type }) => type === "cycle-planned")
				.map(({ data }) => data["changesBelowMinimum"]),
		).toEqual([[], [COIN], []]);
	});

	it("creates no order when the count returns to the executed count", async () => {
		const { engine, decideNextDay, trades, store, executedCount } = setUpCounts();
		await decideNextDay(6);
		engine.engageKillSwitch("test");
		await decideNextDay(7);
		engine.releaseKillSwitch("test");
		await decideNextDay(6);
		expect(trades()).toEqual(["buy 6"]);
		expect(store.orders.size).toBe(2);
		expect(executedCount()).toBe(6);
	});

	it("counts as traded without an order when the position is already on target", async () => {
		const { model, decideNextDay, trades, executedCount } = setUpCounts();
		await decideNextDay(6);
		model.weightPerModel = 0.012;
		await decideNextDay(5);
		expect(trades()).toEqual(["buy 6"]);
		expect(executedCount()).toBe(5);
	});

	it("keeps the executed count while frozen and trades the change afterwards", async () => {
		const { model, engine, marketData, clock, exchange, store } = setUpCounts(["ETH-USDT"]);
		model.count = 9;
		await engine.tick();
		model.count = 8;
		marketData.withoutCandle = [COIN];
		clock.time += DAY_MS + 30 * 60_000;
		await engine.tick();
		expect(store.cycles.size).toBe(2);
		expect(store.getExecutedCounts()).toEqual({ [COIN]: 9 });
		marketData.withoutCandle = [];
		clock.time += DAY_MS;
		await engine.tick();
		expect(exchange.submitted.map(({ side }) => side)).toEqual(["buy", "sell"]);
		expect(store.getExecutedCounts()).toEqual({ [COIN]: 8 });
	});

	it("starts again from 0 after a flatten", async () => {
		const { engine, decideNextDay, trades, executedCount } = setUpCounts();
		await decideNextDay(6);
		engine.requestFlatten("test");
		await engine.continueFlatten();
		expect(executedCount()).toBe(0);
		engine.releaseKillSwitch("test");
		await decideNextDay(6);
		expect(trades()).toEqual(["buy 6", "sell 6", "buy 6"]);
		expect(executedCount()).toBe(6);
	});
});

describe("a position near the exchange minimum", () => {
	it("is reported as dust once, and closed when it is above the minimum", async () => {
		const { setMinimum, marketData, decideNextDay, trades, store, position } = setUpCounts();
		await decideNextDay(1);
		setMinimum({ minNotional: new Decimal(150) });
		for (let day = 0; day < 3; day += 1) {
			await decideNextDay(0);
		}
		expect(trades()).toEqual(["buy 1"]);
		expect(store.orders.size).toBe(1);
		const dustEvents = store.events.filter(({ type }) => type === "dust-found");
		expect(dustEvents.map(({ data }) => data)).toEqual([
			{ cycleId: [...store.cycles.keys()][1], instrumentId: COIN, quantity: "1" },
		]);
		expect(store.getLatestCycle()?.dust).toEqual([COIN]);

		marketData.fixedPrice = 160;
		await decideNextDay(0);
		expect(trades()).toEqual(["buy 1", "sell 1"]);
		expect(await position()).toBe("0");
		expect(store.getLatestCycle()?.dust).toEqual([]);
	});

	it("is not reported again after a day on which it was frozen", async () => {
		const { model, setMinimum, createEngine, marketData, clock, store } = setUpCounts(["ETH-USDT"]);
		const decideAfterGrace = async () => {
			clock.time += DAY_MS;
			await createEngine().tick();
		};
		clock.time += 30 * 60_000;
		model.count = 1;
		await decideAfterGrace();
		setMinimum({ minNotional: new Decimal(150) });
		model.count = 0;
		await decideAfterGrace();
		marketData.withoutCandle = [COIN];
		await decideAfterGrace();
		marketData.withoutCandle = [];
		await decideAfterGrace();
		expect(store.cycles.size).toBe(4);
		expect(store.events.filter(({ type }) => type === "dust-found")).toHaveLength(1);
	});

	it("is closed fully instead of leaving a remainder below the minimum", async () => {
		const { setMinimum, decideNextDay, trades, position, executedCount } = setUpCounts();
		await decideNextDay(5);
		setMinimum({ minNotional: new Decimal(250) });
		await decideNextDay(2);
		expect(trades()).toEqual(["buy 5", "sell 5"]);
		expect(await position()).toBe("0");
		expect(executedCount()).toBe(2);
	});

	it("stays pending when both the reduction and the remainder are below the minimum", async () => {
		const { setMinimum, decideNextDay, trades, executedCount } = setUpCounts();
		await decideNextDay(5);
		setMinimum({ minNotional: new Decimal(350) });
		await decideNextDay(3);
		expect(trades()).toEqual(["buy 5"]);
		expect(executedCount()).toBe(5);
	});
});

/** Starts with 100 of cash and three coins, at a price of 100 and with a minimum of 1. */
function setUpShortOfCash(
	costs = { feeRate: "0.001", slippageRate: "0.0005" },
	maxSpread?: string,
) {
	const model = { targets: {}, counts: {} };
	const setup = setUp(
		{
			decide: () => ({
				targets: new Map(Object.entries(model.targets)),
				longModelCounts: new Map(Object.entries(model.counts)),
				state: null,
			}),
		},
		{
			maxPositionWeight: "1",
			maxUnpricedWeight: "1",
			...(maxSpread !== undefined && { maxSpread }),
		},
		{
			execution: { cashBuffer: "0", minTradeWeight: "0", driftBand: "0.2" },
			paper: { initialCash: "100", ...costs },
		},
	);
	setup.marketData.fixedPrice = 100;
	const { clock, createEngine } = setup;
	const decideNextDay = async (targets: Record<string, number>) => {
		model.targets = targets;
		model.counts = Object.fromEntries(Object.keys(targets).map((id) => [id, 1]));
		clock.time += DAY_MS;
		await createEngine().tick();
	};
	return { ...setup, decideNextDay };
}

describe("buys above the available cash", () => {
	it("are all filled in part and stay pending until cash is there", async () => {
		const { decideNextDay, exchange, statuses, store } = setUpShortOfCash();
		await decideNextDay({ "BTC-USDT": 0.6 });
		await decideNextDay({ "BTC-USDT": 0.6, "ETH-USDT": 0.4, "SOL-USDT": 0.4 });
		expect(statuses()).toEqual(["filled", "filled", "filled"]);
		const { cash, positions } = await exchange.getSnapshot();
		expect(cash.toNumber()).toBeGreaterThanOrEqual(0);
		expect(cash.toNumber()).toBeLessThan(0.2);
		expect(positions.get("ETH-USDT")?.toNumber()).toBeCloseTo(0.2, 2);
		expect(positions.get("SOL-USDT")?.toNumber()).toBeCloseTo(0.2, 2);
		expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 1 });

		await decideNextDay({ "ETH-USDT": 0.4, "SOL-USDT": 0.4 });
		expect(new Set(statuses())).toEqual(new Set(["filled"]));
		expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 0, "ETH-USDT": 1, "SOL-USDT": 1 });
	});

	it("do not count the proceeds of a coin without a quote", async () => {
		const { decideNextDay, marketData, exchange, store, clock } = setUpShortOfCash();
		clock.time += WAIT_MS;
		await decideNextDay({ "BTC-USDT": 0.6 });
		marketData.withoutQuote = ["BTC-USDT"];
		await decideNextDay({ "ETH-USDT": 0.8 });
		expect([...store.orders.values()].map(({ side, status }) => `${side} ${status}`)).toEqual([
			"buy filled",
			"sell rejected",
			"buy filled",
		]);
		expect((await exchange.getSnapshot()).cash.toNumber()).toBeGreaterThanOrEqual(0);
	});

	it("do not count the proceeds of a frozen coin", async () => {
		const { decideNextDay, marketData, exchange, statuses, clock } = setUpShortOfCash();
		clock.time += 30 * 60_000;
		await decideNextDay({ "BTC-USDT": 0.6 });
		marketData.withoutCandle = ["BTC-USDT"];
		await decideNextDay({ "ETH-USDT": 0.8 });
		expect(statuses()).toEqual(["filled", "filled"]);
		expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual(["BTC-USDT", "ETH-USDT"]);
	});

	it("leave no share to a coin without a quote", async () => {
		const { decideNextDay, marketData, exchange, clock } = setUpShortOfCash({
			feeRate: "0",
			slippageRate: "0",
		});
		clock.time += WAIT_MS;
		await decideNextDay({ "BTC-USDT": 0.5 });
		marketData.withoutQuote = ["SOL-USDT"];
		await decideNextDay({ "BTC-USDT": 0.5, "ETH-USDT": 0.4, "SOL-USDT": 0.4 });
		expect((await exchange.getSnapshot()).positions.get("ETH-USDT")?.toString()).toBe("0.4");
	});
});

describe("a fill that is found later", () => {
	it.each(["unknown", "submitting"] as const)(
		"updates the executed count once when the order was %s",
		async (status) => {
			const { createEngine, clock, store, exchange, decideNextDay, trades, executedCount } =
				setUpCounts();
			await decideNextDay(6);
			exchange.failure = "lost-response";
			await decideNextDay(5);
			exchange.failure = "none";
			const [order] = store.getOrdersByStatus(["unknown"]);
			if (order) {
				store.saveOrder({ ...order, status });
			}
			expect(executedCount()).toBe(6);
			const saveOrder = vi.spyOn(store, "saveOrder");
			for (let restart = 0; restart < 3; restart += 1) {
				clock.time += 60_000;
				await createEngine().tick();
			}
			expect(executedCount()).toBe(5);
			expect(saveOrder.mock.calls.filter(([, counts]) => counts !== undefined)).toHaveLength(1);
			await decideNextDay(5);
			expect(trades()).toEqual(["buy 6", "sell 1"]);
		},
	);

	it("corrects a change that filled while a later cycle was decided", async () => {
		const { exchange, decideNextDay, position, executedCount } = setUpCounts();
		await decideNextDay(9);
		exchange.hidesOutcome = true;
		await decideNextDay(10);
		await decideNextDay(9);
		exchange.hidesOutcome = false;
		await decideNextDay(9);
		expect(await position()).toBe("9");
		expect(executedCount()).toBe(9);
	});
});

const heldIds = async ({ exchange }: ReturnType<typeof setUpBot>) => [
	...(await exchange.getSnapshot()).positions.keys(),
];
const eventTypes = ({ store }: ReturnType<typeof setUpBot>) =>
	store.events.map(({ type }) => type).filter((type) => type.startsWith("flatten-"));

describe("an open flatten", () => {
	it.each(["withOldQuote", "withoutQuote"] as const)(
		"sells the others at once and a coin without a fresh quote later, across a cycle (%s)",
		async (problem) => {
			const bot = setUpBot();
			const { engine, marketData, store, tickAfter } = bot;
			await tickAfter(0);
			marketData[problem] = ["BTC-USDT"];
			engine.requestFlatten("test");
			await tickAfter(300_000);
			expect(await heldIds(bot)).toEqual(["BTC-USDT"]);
			expect(store.getExecutedCounts()).toEqual({
				"BTC-USDT": 1,
				"ETH-USDT": 0,
				"SOL-USDT": 0,
			});

			const orders = [...store.orders.values()];
			await tickAfter(DAY_MS + WAIT_MS);
			expect(store.getLatestCycle()).toMatchObject({
				kind: "rebalance",
				candleOpenTime: Date.UTC(2026, 0, 2),
			});
			expect(store.getStrategyState()?.lastCandleTimes["ETH-USDT"]).toBe(Date.UTC(2026, 0, 2));
			expect([...store.orders.values()]).toEqual(orders);
			expect(eventTypes(bot)).toEqual(["flatten-requested"]);

			marketData[problem] = [];
			await tickAfter(300_000);
			expect(await heldIds(bot)).toEqual([]);
			expect(store.getExecutedCounts()).toEqual({
				"BTC-USDT": 0,
				"ETH-USDT": 0,
				"SOL-USDT": 0,
			});
			expect(store.getKillSwitch()).toEqual({
				engaged: true,
				reason: "test",
				changedAt: START,
			});
			await tickAfter(300_000);
			expect(eventTypes(bot)).toEqual(["flatten-requested", "flatten-finished"]);
		},
	);

	it("keeps a sale that was not sent through a daily cycle, and then counts it as sold", async () => {
		const bot = setUpBot();
		const { engine, exchange, store, failQuotesDuringSubmission, tickAfter, submittedIds } = bot;
		await tickAfter(0);
		failQuotesDuringSubmission("BTC-USDT");
		engine.requestFlatten("test");
		await tickAfter(300_000);
		await tickAfter(DAY_MS);
		expect(store.getLatestCycle()?.kind).toBe("rebalance");
		expect(store.getOrdersByStatus(["planned"])).toMatchObject([{ instrumentId: "BTC-USDT" }]);

		exchange.onSubmit = () => {};
		await tickAfter(300_000);
		expect(await heldIds(bot)).toEqual([]);
		expect(store.getExecutedCounts()["BTC-USDT"]).toBe(0);
		expect(new Set(submittedIds("BTC-USDT").slice(1)).size).toBe(1);
		expect(eventTypes(bot)).toEqual(["flatten-requested", "flatten-finished"]);
	});

	it("plans no order when it is requested while a cycle is being decided", async () => {
		const bot = setUpBot();
		const { engine, model, marketData, store, tickAfter } = bot;
		await tickAfter(0);
		const getCandles = marketData.getCandles.bind(marketData);
		vi.spyOn(marketData, "getCandles").mockImplementation(async (request) => {
			if (!store.getKillSwitch().engaged) {
				engine.requestFlatten("test");
			}
			return getCandles(request);
		});
		model.targets = new Map();
		await tickAfter(DAY_MS);
		expect(store.getLatestCycle()?.kind).toBe("rebalance");
		expect(store.orders.size).toBe(3);
		await tickAfter(300_000);
		expect(await heldIds(bot)).toEqual([]);
	});

	it("sells nothing more after the release, which ends it in one write", async () => {
		const bot = setUpBot();
		const { engine, marketData, store, exchange, failQuotesDuringSubmission, tickAfter } = bot;
		await tickAfter(0);
		failQuotesDuringSubmission("BTC-USDT");
		marketData.withoutQuote = ["ETH-USDT"];
		engine.requestFlatten("test");
		await tickAfter(300_000);
		const setKillSwitch = vi.spyOn(store, "setKillSwitch");
		engine.releaseKillSwitch("owner");
		expect(setKillSwitch.mock.calls).toMatchObject([
			[{ engaged: false }, [{ instrumentId: "BTC-USDT", status: "expired" }]],
		]);
		expect(store.getKillSwitch().flatten).toBeUndefined();

		exchange.onSubmit = () => {};
		marketData.withoutQuote = [];
		await tickAfter(300_000);
		expect(await heldIds(bot)).toEqual(["BTC-USDT", "ETH-USDT"]);
		expect(eventTypes(bot)).toEqual(["flatten-requested", "flatten-canceled"]);
	});

	it("is not changed by a second request, and survives another stop", async () => {
		const bot = setUpBot();
		const { clock, engine, marketData, store, tickAfter } = bot;
		await tickAfter(0);
		marketData.withoutQuote = ["BTC-USDT"];
		engine.requestFlatten("first");
		await tickAfter(300_000);
		const { events, orders, cycles } = structuredClone({
			events: store.events,
			orders: store.orders,
			cycles: store.cycles,
		});
		const killSwitch = store.getKillSwitch();
		clock.time += 1000;
		engine.requestFlatten("second");
		expect(store.getKillSwitch()).toEqual(killSwitch);
		expect({ events: store.events, orders: store.orders, cycles: store.cycles }).toEqual({
			events,
			orders,
			cycles,
		});

		engine.engageKillSwitch("third");
		expect(store.getKillSwitch()).toMatchObject({
			reason: "third",
			flatten: { requestedAt: START },
		});
	});

	it("waits for an unresolved buy and sells what it bought", async () => {
		const bot = setUpBot();
		const { engine, exchange, store, tickAfter } = bot;
		exchange.hidesOutcome = true;
		await tickAfter(0);
		engine.requestFlatten("test");
		await tickAfter(60_000);
		expect(eventTypes(bot)).toEqual(["flatten-requested"]);
		exchange.hidesOutcome = false;
		await tickAfter(300_000);
		await tickAfter(300_000);
		expect(await heldIds(bot)).toEqual([]);
		expect(eventTypes(bot)).toEqual(["flatten-requested", "flatten-finished"]);
		expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 0 });
	});

	it("sells the rest after a partial fill", async () => {
		const bot = setUpBot();
		const { engine, exchange, tickAfter } = bot;
		await tickAfter(0);
		exchange.partialFill = "0.01";
		engine.requestFlatten("test");
		await tickAfter(300_000);
		expect(await heldIds(bot)).toHaveLength(3);
		exchange.partialFill = null;
		await tickAfter(300_000);
		expect(await heldIds(bot)).toEqual([]);
	});

	it("does not take a position for dust because of one low bid", async () => {
		const bot = setUpBot();
		const { engine, marketData, tickAfter } = bot;
		await tickAfter(0);
		const getQuotes = marketData.getQuotes.bind(marketData);
		const spy = vi
			.spyOn(marketData, "getQuotes")
			.mockImplementation(async (ids) =>
				(await getQuotes(ids)).map((quote) => ({ ...quote, bid: new Decimal("0.01") })),
			);
		engine.requestFlatten("test");
		await tickAfter(300_000);
		expect(await heldIds(bot)).toHaveLength(3);
		spy.mockRestore();
		await tickAfter(300_000);
		expect(await heldIds(bot)).toEqual([]);
	});

	it("ends with dust, which needs a fresh quote to be told from a position", async () => {
		const { engine, setMinimum, marketData, decideNextDay, store, clock } = setUpCounts();
		await decideNextDay(1);
		setMinimum({ minNotional: new Decimal(150) });
		marketData.withoutQuote = [COIN];
		engine.requestFlatten("test");
		await engine.continueFlatten();
		expect(store.getKillSwitch().flatten).toEqual({ requestedAt: clock.time });
		marketData.withoutQuote = [];
		await engine.continueFlatten();
		expect(store.getKillSwitch().flatten).toBeUndefined();
		expect(store.events.at(-1)).toMatchObject({
			type: "flatten-finished",
			data: { requestedAt: clock.time, dust: [COIN] },
		});
	});
});

describe("invalid long-model counts", () => {
	it.each([
		[
			"outside the universe",
			new Map([
				[COIN, 1],
				["DOGE-USDT", 1],
			]),
		],
		["not a whole number", new Map([[COIN, 1.5]])],
		["missing for a target", new Map<string, number>()],
	])("are refused when one is %s", async (_name, longModelCounts) => {
		const { engine, store } = setUp({
			decide: () => ({ targets: new Map([[COIN, 0.1]]), longModelCounts, state: null }),
		});
		await expect(engine.tick()).rejects.toThrow("long-model count");
		expect(store.cycles.size).toBe(0);
	});
});

describe("a tick without decisions", () => {
	it("marks the account to market, but saves no cycle and sends no order", async () => {
		const { engine, exchange, store } = setUp();
		expect(await engine.tick({ canDecide: false })).toEqual({ hasFreshPrices: true });
		expect(store.cycles.size).toBe(0);
		expect(exchange.submitted).toEqual([]);
		expect(store.getRiskDay()).toMatchObject({ startEquity: "10000" });

		await engine.tick();
		expect(store.cycles.size).toBe(1);
	});

	it("continues an open flatten", async () => {
		const { engine, exchange } = setUp();
		await engine.tick();
		engine.requestFlatten("owner");
		await engine.tick({ canDecide: false });
		expect((await exchange.getSnapshot()).positions.size).toBe(0);
	});
});

describe("the prices of a tick", () => {
	it("are not fresh when the quotes are old", async () => {
		const { engine, marketData } = setUp();
		expect(await engine.tick()).toEqual({ hasFreshPrices: true });
		marketData.quoteDelayMs = 60_000;
		expect(await engine.tick()).toEqual({ hasFreshPrices: false });
	});
});

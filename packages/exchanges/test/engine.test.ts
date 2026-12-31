import type {
	Candle,
	CandleRequest,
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
const WEIGHTS = { "BTC-USDT": 0.15, "ETH-USDT": 0.15, "SOL-USDT": 0.15 };

class TestMarketData extends SyntheticMarketData {
	priceFactor = 1;
	quoteDelayMs = 0;
	/** Instruments whose newest candle has not arrived. */
	withoutCandle: Array<string> = [];
	withoutQuote: Array<string> = [];
	/** Instruments whose quote has lost its bid. */
	withoutBid: Array<string> = [];

	override async getCandles(request: CandleRequest): Promise<Array<Candle>> {
		const candles = await super.getCandles(request);
		return this.withoutCandle.includes(request.instrumentId) ? candles.slice(0, -1) : candles;
	}

	override async getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>> {
		const quotes = await super.getQuotes(
			instrumentIds.filter((id) => !this.withoutQuote.includes(id)),
		);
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
	onSubmit: () => void = () => {};

	override async submitOrder(order: MarketOrder): Promise<OrderReport> {
		this.submitted.push(order);
		this.onSubmit();
		if (this.failure === "lost-request") {
			throw new Error("timeout");
		}
		const report = await super.submitOrder(order);
		if (this.failure === "lost-response") {
			throw new Error("timeout");
		}
		return report;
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
) {
	const clock = { time: START, now: () => clock.time };
	const config = parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "fixed-weight", interval: "1d", weights: WEIGHTS },
		risk,
		execution: {},
		paper: { initialCash: "10000", feeRate: "0.001", slippageRate: "0.0005" },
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
	});
	const strategy = { ...createStrategy(config.strategy), ...strategyOverrides };
	const createEngine = () =>
		new AccountEngine({ config, strategy, marketData, exchange, store, clock });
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

		clock.time = Date.UTC(2026, 0, 3, 0, 5);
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

describe("stale data", () => {
	it("holds orders back while quotes are stale and drops them when the plan is old", async () => {
		const { engine, marketData, exchange, clock, statuses } = setUp();
		marketData.quoteDelayMs = 60_000;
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
		const { engine, marketData, clock, store, statuses } = setUp();
		await engine.tick();
		marketData.priceFactor = 0.85;
		clock.time += 3_600_000;
		await engine.tick();
		expect(store.getRiskDay()?.lossLimitHit).toBe(true);
		expect(store.events.filter((event) => event.type === "daily-loss-limit-hit")).toHaveLength(1);

		store.cycles.clear();
		await engine.tick();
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
		await expect(engine.flatten()).rejects.toThrow("engaged kill switch");
		engine.engageKillSwitch("test");
		await engine.flatten();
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

describe("a missing newest candle", () => {
	const NEXT_DECISION = START + DAY_MS;
	const NEXT_DEADLINE = NEXT_DECISION + 30 * 60_000;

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
			universe: ["BTC-USDT", "ETH-USDT"],
			decide: () => ({ targets: new Map([["ETH-USDT", 0.1]]), state: null }),
		});
		marketData.withoutCandle = ["BTC-USDT"];
		clock.time = Date.UTC(2026, 0, 2, 0, 35);
		await engine.tick();
		expect(store.cycles.size).toBe(1);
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
		clock.time += DAY_MS;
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
		engine.engageKillSwitch("test");
		await engine.flatten();
		expect([...(await exchange.getSnapshot()).positions.keys()]).toEqual(["BTC-USDT"]);
		expect(statuses().slice(3)).toEqual(["rejected", "filled", "filled"]);
	});

	it("forgets the price of an instrument that is neither held nor in the universe", async () => {
		const { engine, store } = setUp();
		store.setLastPrices({ "OLD-USDT": { price: "1", timestamp: 0 } });
		await engine.tick();
		expect(Object.keys(store.getLastPrices())).toEqual(Object.keys(WEIGHTS));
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
	clock.time += DAY_MS;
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

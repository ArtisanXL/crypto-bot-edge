import {
	AccountEngine,
	createStrategy,
	DAY_MS,
	Decimal,
	MemoryAccountStore,
	parseTradingAccountConfig,
} from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import type { RecordedInstrument, RecordedVolume } from "../src/index.ts";
import { MemoryPaperStore, PaperExchange, RecordedMarketData } from "../src/index.ts";

const MINUTE_MS = 60_000;
const DAY = Date.UTC(2025, 0, 2);
const FILL_TIME = DAY + 35 * MINUTE_MS;

function volumeAt(minute: number, baseVolume: string, quoteVolume: string): RecordedVolume {
	return { openTime: DAY + minute * MINUTE_MS, baseVolume, quoteVolume };
}

function setUp(fillVolumes: Array<RecordedVolume>, candleDays = [-2, -1, 0]) {
	const instrument: RecordedInstrument = {
		id: "ABC-USDT",
		marketType: "spot",
		tickSize: new Decimal("0.01"),
		lotSize: new Decimal("0.001"),
		minNotional: new Decimal(5),
		candles: candleDays.map((day) => ({
			openTime: DAY + day * DAY_MS,
			open: 100,
			high: 120,
			low: 90,
			close: 110 + day,
			volume: 1000,
		})),
		fillVolumes,
	};
	const clock = { time: FILL_TIME, now: () => clock.time };
	const marketData = new RecordedMarketData([instrument], clock);
	const config = parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "fixed-weight", interval: "1d", weights: { "ABC-USDT": 0.1 } },
		risk: {},
		execution: {},
		paper: { initialCash: "1000", feeRate: "0.001", slippageRate: "0.001" },
	});
	const store = new MemoryAccountStore();
	const exchange = new PaperExchange({
		marketData,
		store: new MemoryPaperStore(),
		lastPrices: store,
		...config.paper,
	});
	const strategy = createStrategy(config.strategy);
	const engine = new AccountEngine({ config, strategy, marketData, exchange, store, clock });
	return { clock, marketData, exchange, store, engine };
}

describe("recorded quotes", () => {
	it("weighs the fill window by volume and ignores trades outside it", async () => {
		const { marketData } = setUp([
			volumeAt(0, "10", "9000"),
			volumeAt(5, "1", "100"),
			volumeAt(30, "2", "300"),
			volumeAt(35, "10", "9000"),
		]);
		const [quote] = await marketData.getQuotes(["ABC-USDT"]);
		expect(quote?.bid.toFixed(2)).toBe("133.33");
		expect(quote).toMatchObject({ ask: quote?.bid, timestamp: FILL_TIME });
	});

	it("fills one unit at quote 100 for 100.10 plus a fee of 0.1001", async () => {
		const { exchange } = setUp([volumeAt(5, "1", "100")]);
		const report = await exchange.submitOrder({
			clientOrderId: "one",
			instrumentId: "ABC-USDT",
			side: "buy",
			quantity: new Decimal(1),
			reduceOnly: false,
		});
		expect(report.averagePrice?.toString()).toBe("100.1");
		expect(report.fee.toString()).toBe("0.1001");
	});

	it("gives no quote when nothing was traded in the fill window", async () => {
		const { marketData } = setUp([volumeAt(5, "0", "0")]);
		expect(await marketData.getQuotes(["ABC-USDT"])).toEqual([]);
	});

	it("uses the close from 23:59 UTC and refuses quotes before 00:35 UTC", async () => {
		const { marketData, clock } = setUp([volumeAt(5, "1", "100")]);
		clock.time = DAY + DAY_MS - MINUTE_MS;
		const [quote] = await marketData.getQuotes(["ABC-USDT"]);
		expect(quote?.bid.toString()).toBe("110");
		clock.time = FILL_TIME - 1;
		await expect(marketData.getQuotes(["ABC-USDT"])).rejects.toThrow("before 00:35");
	});
});

describe("a halted instrument", () => {
	const order = {
		clientOrderId: "one",
		instrumentId: "ABC-USDT",
		side: "buy" as const,
		quantity: new Decimal(1),
		reduceOnly: false,
	};

	it.each([
		["its newest daily candle", [volumeAt(5, "1", "100")], [-2, 0]],
		["trades in the fill window", [volumeAt(35, "1", "100")], [-2, -1, 0]],
	])("without %s refuses orders and keeps its last price", async (_, volumes, candleDays) => {
		const { engine, exchange, store } = setUp(volumes, candleDays);
		const lastPrices = { "ABC-USDT": { price: "108", timestamp: DAY - DAY_MS - MINUTE_MS } };
		store.setLastPrices(lastPrices);
		expect(await exchange.submitOrder(order)).toMatchObject({
			status: "rejected",
			reason: "no-market-data",
		});
		await engine.tick();
		expect(store.getLastPrices()).toEqual(lastPrices);
	});

	it("is valued at the day's close when it traded after the fill window", async () => {
		const { engine, store, clock } = setUp([volumeAt(35, "1", "100")]);
		await engine.tick();
		clock.time = DAY + DAY_MS - MINUTE_MS;
		await engine.markToMarket();
		expect(store.getLastPrices()["ABC-USDT"]).toEqual({ price: "110", timestamp: clock.time });
	});
});

describe("recorded candles", () => {
	const request = { instrumentId: "ABC-USDT", interval: "1d" as const, count: 5 };

	it("refuses a candle that is not closed yet", async () => {
		const { marketData, clock } = setUp([]);
		clock.time = DAY + DAY_MS - 1;
		await expect(marketData.getCandles({ ...request, lastOpenTime: DAY })).rejects.toThrow(
			"not closed yet",
		);
	});

	it("leaves out days that were not recorded", async () => {
		const { marketData } = setUp([]);
		const candles = await marketData.getCandles({ ...request, lastOpenTime: DAY - DAY_MS });
		expect(candles.map((candle) => candle.close)).toEqual([108, 109]);
	});
});

describe("a history with a gap", () => {
	it("counts available candles, not calendar days", async () => {
		const { marketData } = setUp([], [-9, -8, -4, -1, 0]);
		const candles = await marketData.getCandles({
			instrumentId: "ABC-USDT",
			interval: "1d",
			count: 3,
			lastOpenTime: DAY - DAY_MS,
		});
		expect(candles.map((candle) => candle.close)).toEqual([102, 106, 109]);
	});
});

describe("valuing the account", () => {
	it("creates no cycle and no order, even when the day has no decision yet", async () => {
		const { engine, store, clock } = setUp([volumeAt(5, "1", "100")]);
		clock.time = DAY + DAY_MS - MINUTE_MS;
		await engine.markToMarket();
		expect(store.cycles.size).toBe(0);
		expect(store.orders.size).toBe(0);
		expect(store.getRiskDay()).toMatchObject({ day: "2025-01-02", lastEquity: "1000" });
	});
});

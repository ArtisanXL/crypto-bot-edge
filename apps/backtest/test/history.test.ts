import type { Strategy } from "@crypto-bot-edge/core";
import { DAY_MS, parseTradingAccountConfig } from "@crypto-bot-edge/core";
import { expect, it } from "vite-plus/test";
import { createBuyAndHoldStrategy, simulate } from "../src/backtest.ts";
import type { Dataset } from "../src/history.ts";
import {
	DAILY_TICKS,
	fillMissingDays,
	HistoricalMarketData,
	withDelistings,
} from "../src/history.ts";
import { runTimingTest } from "../src/random-timing.ts";
import { delayedByOneCandle } from "../src/research-strategies.ts";
import { blockBootstrapInterval } from "../src/statistics.ts";

const from = Date.UTC(2025, 0, 2);
const to = from + 6 * DAY_MS;

function instrument(id: string, prices: ReadonlyArray<[open: number, close: number]>) {
	return {
		id,
		medianDailyQuoteVolume: 1,
		tickSize: "0.01",
		lotSize: "0.0001",
		minNotional: "5",
		filledDays: 0,
		candles: prices.map(([open, close], day): Dataset["instruments"][number]["candles"][number] => [
			from + (day - 1) * DAY_MS,
			open,
			Math.max(open, close),
			Math.min(open, close),
			close,
			1,
		]),
	};
}

const dataset: Dataset = {
	source: "test",
	fetchedAt: "2025-01-08T00:00:00Z",
	selection: { rule: "test", symbolsConsidered: 2, symbolsNoLongerTrading: 1, eligible: 2 },
	instruments: [
		instrument("A-USDT", [
			[100, 100],
			[100, 110],
			[120, 130],
			[130, 125],
			[125, 140],
			[140, 150],
			[150, 160],
		]),
		instrument("B-USDT", [
			[50, 50],
			[50, 50],
			[50, 50],
			[40, 1],
		]),
	],
};

const options = {
	config: parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "trend-basket", instruments: ["A-USDT"] },
		risk: { maxPositionWeight: "1", maxDailyLoss: "1" },
		execution: { cashBuffer: "0.01" },
		paper: { initialCash: "10000", feeRate: "0", slippageRate: "0" },
	}),
	createMarketData: (clock: { now(): number }) => new HistoricalMarketData(dataset, clock),
	tickOffsets: DAILY_TICKS,
	from,
	to,
};

const holdBoth = createBuyAndHoldStrategy({ universe: ["A-USDT", "B-USDT"], interval: "1d" });

/** Holds A for the day after it closed above 105 for the first time. */
const buyAfterRise: Strategy = {
	id: "buy-after-rise",
	version: "1",
	interval: "1d",
	universe: ["A-USDT"],
	lookback: 1,
	decide: ({ candles }) => {
		const isUp = (candles.get("A-USDT")?.[0]?.close ?? 0) > 105;
		return { targets: new Map([["A-USDT", isUp ? 1 : 0]]), state: null };
	},
};

it("fills at the open after the candle that was decided on", async () => {
	const { summary } = await simulate(options, buyAfterRise);
	expect(summary.tradeCount).toBe(1);
	expect(summary.netReturn).toBeCloseTo(0.99 * (160 / 120 - 1), 4);
	const late = await simulate(options, delayedByOneCandle(buyAfterRise));
	expect(late.summary.netReturn).toBeCloseTo(0.99 * (160 / 130 - 1), 4);
});

it("refuses candles that are not closed and days before the first price", async () => {
	const market = new HistoricalMarketData(dataset, { now: () => from + DAY_MS / 2 });
	const request = { instrumentId: "A-USDT", interval: "1d" as const, count: 1 };
	await expect(market.getCandles({ ...request, lastOpenTime: from })).rejects.toThrow("not closed");
	await expect(market.getCandles({ ...request, lastOpenTime: from - 2 * DAY_MS })).rejects.toThrow(
		"No recorded price",
	);
	const [quote] = await market.getQuotes(["A-USDT"]);
	expect(quote?.bid.toNumber()).toBe(100);
});

it("sells a delisted coin at the open of its last day and attributes the loss", async () => {
	const { summary, profitByInstrument } = await simulate(
		options,
		withDelistings(holdBoth, dataset, to),
	);
	const lossShare = (profitByInstrument["B-USDT"] ?? 0) / 4950;
	expect(lossShare).toBeLessThan(-0.19);
	expect(lossShare).toBeGreaterThan(-0.22);
	const total = Object.values(profitByInstrument).reduce((sum, value) => sum + value, 0);
	expect(total).toBeCloseTo(Number(summary.finalEquity) - 10_000, 1);
});

it("fills missing days with the previous close and refuses unordered candles", () => {
	const filled = fillMissingDays([
		[0, 1, 2, 1, 2, 5],
		[2 * DAY_MS, 3, 3, 3, 3, 5],
	]);
	expect(filled[1]).toEqual([DAY_MS, 2, 2, 2, 2, 0]);
	expect(filled).toHaveLength(3);
	expect(() =>
		fillMissingDays([
			[DAY_MS, 1, 1, 1, 1, 1],
			[0, 1, 1, 1, 1, 1],
		]),
	).toThrow("out of order");
});

it("tells well-timed weights from the same weights on other dates", () => {
	const returns = Array.from({ length: 100 }, (_, day) => [day < 20 ? 0.01 : -0.01]);
	const weights = returns.map(([value]) => [(value ?? 0) > 0 ? 1 : 0]);
	const input = { returns, costRate: 0.002, draws: 200, seed: 1 };
	const timed = runTimingTest({ ...input, weights });
	expect(timed.beatenShare).toBe(1);
	expect(timed.netReturn).toBeCloseTo(0.998 * 1.01 ** 20 * 0.998 - 1, 10);
	expect(runTimingTest({ ...input, weights: returns.map(() => [1]) }).beatenShare).toBe(0);
});

function interval() {
	return blockBootstrapInterval({
		length: 200,
		blockLength: 10,
		draws: 300,
		seed: 3,
		statistic: (rows) => rows.reduce((sum, row) => sum + (row % 2), 0) / rows.length,
	});
}

it("gives a repeatable bootstrap interval around the sample mean", () => {
	expect(interval()).toEqual(interval());
	expect(interval()[0]).toBeLessThanOrEqual(0.5);
	expect(interval()[1]).toBeGreaterThanOrEqual(0.5);
});

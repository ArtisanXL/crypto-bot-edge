import { expect, it } from "vite-plus/test";
import type { Candle, JsonValue } from "../src/index.ts";
import {
	annualizedVolatility,
	createStrategy,
	createTrendBasketStrategy,
	DAY_MS,
	nextTrailingStop,
	parseTradingAccountConfig,
} from "../src/index.ts";

const params = {
	instruments: ["A", "B"],
	lookbacks: [3, 5],
	volatilityWindow: 4,
	targetVolatility: 0.25,
	maxScale: 1,
	resizeThreshold: 0.2,
};

function candles(closes: ReadonlyArray<number>, firstDay = 0): Array<Candle> {
	return closes.map((close, index) => ({
		openTime: (firstDay + index) * DAY_MS,
		open: close,
		high: close,
		low: close,
		close,
		volume: 1,
	}));
}

function decide(a: Array<Candle>, b: Array<Candle>, state: JsonValue = null) {
	return createTrendBasketStrategy(params).decide({
		candles: new Map([
			["A", a],
			["B", b],
		]),
		state,
	});
}

function fiveDays(series: ReadonlyArray<number>, day: number): Array<Candle> {
	return candles(series.slice(day, day + 5), day);
}

function stops(state: JsonValue) {
	return JSON.stringify(state).match(/"stops":\[[^\]]*\]/gu);
}

function config(strategy: { maxScale?: number }) {
	return parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "trend-basket", instruments: ["BTC-USDT"], ...strategy },
		risk: {},
		execution: {},
		paper: { initialCash: "1000", feeRate: "0.001", slippageRate: "0" },
	});
}

it("enters on a new highest close and exits below a stop that never falls", () => {
	expect(nextTrailingStop([10, 12, 11], null)).toBeNull();
	expect(nextTrailingStop([10, 12, 13], null)).toBe(11.5);
	expect(nextTrailingStop([12, 13, 11.6], 11.5)).toBe(12.3);
	expect(nextTrailingStop([13, 12.4, 12.3], 12.5)).toBeNull();
	expect(nextTrailingStop([20, 14, 15], 18)).toBeNull();
	expect(nextTrailingStop([9, 10, 11], 10.5)).toBe(10.5);
});

it("does not enter on an unchanged price", () => {
	expect(nextTrailingStop([10, 10, 10], null)).toBeNull();
});

it("sizes by the share of long models and by volatility", () => {
	const rising = [100, 110, 100, 111, 125];
	const { targets } = decide(candles(rising), candles([100, 90, 80, 70, 60]));
	const scale = 0.25 / annualizedVolatility(rising, 4);
	expect(scale).toBeLessThan(1);
	expect(targets.get("A")).toBeCloseTo(scale / 2, 12);
	expect(targets.get("B")).toBe(0);
});

it("never uses leverage for a calm coin", () => {
	const { targets } = decide(
		candles([100, 100.01, 100.02, 100.03, 100.04]),
		candles([5, 4, 3, 2, 1]),
	);
	expect(targets.get("A")).toBe(0.5);
});

it("keeps the old size until volatility moves by more than the threshold", () => {
	const flat = candles([5, 4, 3, 2, 1]);
	const first = decide(candles([100, 110, 100, 111, 125]), flat);
	const similar = decide(
		candles([110, 100, 111, 125, 139], 1),
		candles([4, 3, 2, 1, 0.5], 1),
		first.state,
	);
	expect(similar.targets.get("A")).toBe(first.targets.get("A"));
	const calmer = decide(
		candles([125, 139, 140, 141, 142], 4),
		candles([2, 1, 0.5, 0.4, 0.3], 4),
		similar.state,
	);
	expect(calmer.targets.get("A")).toBeGreaterThan((first.targets.get("A") ?? 0) * 1.2);
});

it("replays missed candles as if it had decided every day", () => {
	const closes = [100, 101, 103, 99, 104, 108, 103, 112];
	const other = [9, 8, 7, 8, 9, 10, 11, 10];
	const start = decide(fiveDays(closes, 0), fiveDays(other, 0));
	let daily = start;
	for (const day of [1, 2, 3]) {
		daily = decide(fiveDays(closes, day), fiveDays(other, day), daily.state);
	}
	const caughtUp = decide(fiveDays(closes, 3), fiveDays(other, 3), start.state);
	expect(stops(caughtUp.state)).toEqual(stops(daily.state));
	expect(stops(caughtUp.state)).not.toEqual(stops(start.state));
});

it("rebuilds from candles when the stored state is unusable", () => {
	const a = candles([100, 110, 100, 111, 125]);
	const b = candles([1, 2, 3, 2, 4]);
	const fresh = decide(a, b);
	expect(decide(a, b, { A: "corrupt" })).toEqual(fresh);
	expect(decide(a, b, { A: { lastOpenTime: -DAY_MS, stops: [1, 1], scale: 1 } })).toEqual(fresh);
});

it("is configured with the published defaults and refuses leverage", () => {
	expect(createStrategy(config({}).strategy).lookback).toBe(360);
	expect(() => config({ maxScale: 2 })).toThrow();
});

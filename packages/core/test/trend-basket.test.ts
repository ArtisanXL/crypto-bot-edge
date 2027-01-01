import { describe, expect, it } from "vite-plus/test";
import type { Candle, Strategy, StrategyDecision, StrategyInput } from "../src/index.ts";
import {
	createTrendBasketStrategy,
	createVolatilityBasketStrategy,
	DAY_MS,
	TREND_BASKET_LOOKBACKS,
} from "../src/index.ts";

const FIRST_DAY = Date.UTC(2024, 0, 1);
const strategy = createTrendBasketStrategy();

/** Daily candles with these closes. `gaps` holds the number of missing days before an index. */
function candlesOf(closes: ReadonlyArray<number>, gaps: Record<number, number> = {}) {
	let openTime = FIRST_DAY - DAY_MS;
	return closes.map((close, index): Candle => {
		openTime += (1 + (gaps[index] ?? 0)) * DAY_MS;
		return { openTime, open: close, high: close, low: close, close, volume: 1 };
	});
}

function decide(
	candles: Record<string, ReadonlyArray<Candle>>,
	{
		universe = Object.keys(candles),
		state = null,
		using = strategy,
	}: Partial<Pick<StrategyInput, "universe" | "state">> & { using?: Strategy } = {},
): StrategyDecision {
	const candleOpenTime = Math.max(
		...Object.values(candles).map((series) => series.at(-1)?.openTime ?? 0),
	);
	return using.decide({
		candleOpenTime,
		universe,
		candles: new Map(Object.entries(candles)),
		state,
	});
}

function countLong(closes: ReadonlyArray<number>, gaps?: Record<number, number>) {
	return decide({ A: candlesOf(closes, gaps) }).longModelCounts?.get("A");
}

/** Closes that rise every day, by 0.1% and by `0.1% + spread` in turn. */
function risingCloses(length: number, spread: number): Array<number> {
	const closes = [1];
	while (closes.length < length) {
		const growth = closes.length % 2 === 0 ? 1.001 : 1.001 + spread;
		closes.push((closes.at(-1) ?? 0) * growth);
	}
	return closes;
}

/** Spreads that give 90 returns the named annualized volatility. */
const SPREAD_FOR_50_PERCENT = 0.05205;
const SPREAD_FOR_20_PERCENT = 0.02082;

describe("a trend model", () => {
	it("enters only on a close strictly above all earlier closes in its window", () => {
		expect(countLong([10, 9, 8, 9, 10])).toBe(0);
		expect(countLong([10, 9, 8, 9, 10.01])).toBe(1);
		expect(countLong([10, 10, 10, 10, 10])).toBe(0);
		expect(countLong([50, 10, 9, 8, 9, 10.01])).toBe(1);
	});

	it("stays flat until its window is full", () => {
		expect(countLong([1, 2, 3, 4])).toBe(0);
		expect(countLong([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBe(1);
		expect(countLong([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe(2);
	});

	it("exits only below the stop, not at it", () => {
		expect(countLong([10, 10, 10, 10, 20, 15])).toBe(1);
		expect(countLong([10, 10, 10, 10, 20, 14.99])).toBe(0);
	});

	it("keeps its stop when the midpoint falls", () => {
		const closes = [10, 10, 10, 10, 40, 30, 30, 30, 30, 35];
		expect(countLong(closes)).toBe(1);
		expect(countLong([...closes, 34])).toBe(0);
	});

	it("compares its exit with the stop of the day before", () => {
		const closes = [10, 10, 10, 10, 20, 40, 30, 27, 26];
		expect(countLong(closes)).toBe(1);
		expect(countLong([...closes, 29])).toBe(0);
		expect(countLong([...closes, 30])).toBe(1);
	});

	it("does not enter again on the candle of its exit", () => {
		const closes = [10, 10, 10, 10, 40, 30, 30, 30, 30];
		expect(countLong(closes)).toBe(1);
		expect(countLong([...closes, 34])).toBe(0);
		expect(countLong([...closes, 34, 34.5])).toBe(1);
	});
});

describe("the weight of a coin", () => {
	it.each([
		["halves at twice the target volatility", 361, SPREAD_FOR_50_PERCENT, 9, 1 / 24],
		["does not rise when the volatility is below 25%", 361, SPREAD_FOR_20_PERCENT, 9, 1 / 12],
		["does not rise without any volatility", 361, 0, 9, 1 / 12],
		["follows the share of long models", 100, SPREAD_FOR_50_PERCENT, 6, 1 / 36],
	])("%s", (_, length, spread, count, weight) => {
		const decision = decide({ A: candlesOf(risingCloses(length, spread)) });
		expect(decision.longModelCounts?.get("A")).toBe(count);
		expect(decision.targets.get("A")).toBeCloseTo(weight, 5);
	});

	it.each([
		["a tiny price", 1e-9, 2],
		["a jump by a factor of a million", 1, 1e6],
	])("stays valid and small after %s", (_, price, jump) => {
		const closes = [...Array.from({ length: 360 }, () => price), price * jump];
		const { targets, longModelCounts } = decide({ A: candlesOf(closes) });
		expect(longModelCounts?.get("A")).toBe(9);
		expect(targets.get("A")).toBeGreaterThan(0);
		expect(targets.get("A")).toBeLessThan(1 / 24);
	});

	it("does not depend on how many coins are held", () => {
		const rising = candlesOf(risingCloses(361, 0));
		const falling = candlesOf(risingCloses(361, 0).toReversed());
		const { targets } = decide({ A: rising, B: falling, C: rising });
		expect([...targets.keys()]).toEqual(["A", "C"]);
		expect(targets.get("A")).toBeCloseTo(1 / 12, 10);
	});

	it("is zero until 90 daily returns exist", () => {
		expect(decide({ A: candlesOf(risingCloses(90, 0)) }).targets.size).toBe(0);
		expect(decide({ A: candlesOf(risingCloses(91, 0)) }).targets.size).toBe(1);
	});
});

describe("a gap in the candles", () => {
	it("of up to seven days is bridged with the last available closes", () => {
		expect(countLong([10, 10, 10, 10, 20], { 4: 7 })).toBe(1);
		expect(countLong([10, 10, 10, 10, 20], { 2: 3, 4: 7 })).toBe(1);
	});

	it("of more than seven days starts the history again", () => {
		expect(countLong([10, 10, 10, 10, 20], { 4: 8 })).toBe(0);
		expect(countLong([10, 10, 10, 10, 20, 1, 1, 1, 1, 2], { 5: 8 })).toBe(1);
	});

	it("of more than seven days also ends a trend that the state remembers", () => {
		const candles = candlesOf([10, 10, 10, 10, 20, 21], { 5: 8 });
		const { state, longModelCounts } = decide({ A: candles.slice(0, 5) });
		expect(longModelCounts?.get("A")).toBe(1);
		expect(decide({ A: candles }, { state }).longModelCounts?.get("A")).toBe(0);
	});
});

describe("the strategy state", () => {
	const candles = candlesOf([10, 10, 10, 10, 20]);

	it("is kept for a frozen instrument and dropped for one that left the universe", () => {
		const first = decide({ A: candles, B: candles });
		const second = decide({ C: candles }, { universe: ["A", "C"], state: first.state });
		expect(second.longModelCounts).toEqual(
			new Map([
				["A", 1],
				["C", 1],
			]),
		);
		expect(second.targets.has("A")).toBe(false);
		const third = decide({ C: candles }, { universe: ["B", "C"], state: second.state });
		expect(third.longModelCounts?.get("B")).toBe(0);
	});

	it("gives the same decision for the same input, and from a copy of the state", () => {
		const { state } = decide({ A: candles.slice(0, 4) });
		const next = { A: candles };
		const decision = decide(next, { state });
		expect(decide(next, { state })).toEqual(decision);
		expect(decide(next, { state: structuredClone(state) })).toEqual(decision);
	});
});

describe("a trend basket with other lookbacks", () => {
	const lookbacks = TREND_BASKET_LOOKBACKS.filter((days) => days >= 20);
	const slow = createTrendBasketStrategy({ lookbacks });

	it("ignores trends that are shorter than its lookbacks", () => {
		const candles = { A: candlesOf(risingCloses(19, 0)) };
		expect(decide(candles).longModelCounts?.get("A")).toBe(2);
		expect(decide(candles, { using: slow }).longModelCounts?.get("A")).toBe(0);
	});

	it.each([
		["the full share when all seven models are long", 361, 7, 1 / 24],
		["four sevenths of it when four are long", 100, 4, 1 / 42],
	])("gives a coin %s", (_, length, count, weight) => {
		const candles = { A: candlesOf(risingCloses(length, SPREAD_FOR_50_PERCENT)) };
		const { longModelCounts, targets } = decide(candles, { using: slow });
		expect(longModelCounts?.get("A")).toBe(count);
		expect(targets.get("A")).toBeCloseTo(weight, 5);
	});

	it("continues from its own state", () => {
		const candles = candlesOf(risingCloses(120, 0));
		const { state } = decide({ A: candles.slice(0, 119) }, { using: slow });
		const next = decide({ A: candles }, { using: slow, state });
		expect(next).toEqual(decide({ A: candles }, { using: slow }));
	});

	it("differs from the default only in its lookbacks", () => {
		expect(slow).toMatchObject({
			universe: strategy.universe,
			history: strategy.history,
			parameters: { ...Object(strategy.parameters), lookbacks: [20, 30, 60, 90, 150, 250, 360] },
		});
	});

	it("reads enough candles for the volatility when all lookbacks are short", () => {
		const { history } = createTrendBasketStrategy({ lookbacks: [20] });
		expect(history).toEqual({ withState: 91, withoutState: 182 });
	});

	it("needs at least one lookback", () => {
		expect(() => createTrendBasketStrategy({ lookbacks: [] })).toThrow("lookback");
		expect(() => createTrendBasketStrategy({ lookbacks: [1.5] })).toThrow("lookback");
	});
});

describe("the volatility-sized basket", () => {
	const volatilityBasket = createVolatilityBasketStrategy();
	const decideAlways = (candles: Record<string, ReadonlyArray<Candle>>) =>
		decide(candles, { using: volatilityBasket });

	it.each([
		["4.17% at a volatility of 50%", SPREAD_FOR_50_PERCENT, 0.0417],
		["8.33% at a volatility of 20%", SPREAD_FOR_20_PERCENT, 0.0833],
	])("targets %s, also in a falling coin", (_, spread, weight) => {
		const rising = risingCloses(91, spread);
		const { targets } = decideAlways({
			UP: candlesOf(rising),
			DOWN: candlesOf(rising.map((close, index) => close * 0.99 ** index)),
		});
		expect(targets.get("UP")).toBeCloseTo(weight, 4);
		expect(targets.get("DOWN")).toBeCloseTo(weight, 3);
	});

	it("has the targets of the trend basket while every trend model is long", () => {
		const candles = {
			A: candlesOf(risingCloses(400, SPREAD_FOR_50_PERCENT)),
			B: candlesOf(risingCloses(400, SPREAD_FOR_20_PERCENT)),
			C: candlesOf(risingCloses(400, 0.09), { 380: 5 }),
		};
		const primary = decide(candles);
		expect([...(primary.longModelCounts?.values() ?? [])]).toEqual([9, 9, 9]);
		expect(decideAlways(candles).targets).toEqual(primary.targets);
	});

	it("holds nothing in a coin without 90 daily returns since its last long gap", () => {
		const { targets, longModelCounts } = decideAlways({
			NEW: candlesOf(risingCloses(90, 0)),
			BROKEN: candlesOf(risingCloses(120, 0), { 100: 8 }),
		});
		expect(targets.size).toBe(0);
		expect([...(longModelCounts?.values() ?? [])]).toEqual([0, 0]);
	});

	it("chooses its coins like the trend basket", () => {
		expect(volatilityBasket.universe).toEqual(strategy.universe);
	});
});

import { describe, expect, it } from "vite-plus/test";
import type { SlotDay, TimingDay } from "../src/random-timing.ts";
import { compareWithRandomTiming, drawShifts, scoreShift } from "../src/random-timing.ts";

const settings = { draws: 1000, minShiftDays: 90 };

function slot(longShare: number, fullWeight: number, priceReturn: number): SlotDay {
	return { instrumentId: "A-USDT", longShare, fullWeight, priceReturn };
}

describe("the score of a shift", () => {
	it("is the Sharpe ratio of the strategy's own days without a shift", () => {
		const days: Array<TimingDay> = [
			{ slots: [slot(1, 0.5, 0.06), slot(0, 0.5, 0.5)], cost: 0.01 },
			{ slots: [slot(0.5, 0.4, 0.2), slot(1, 0.1, 0.1)], cost: 0.01 },
			{ slots: [slot(0, 1, 0.9), slot(0.5, 0.2, 0.7)], cost: 0.01 },
		];
		const [mean, deviation] = [0.04, 0.02];
		expect(scoreShift(days, 0)).toBeCloseTo((mean / deviation) * Math.sqrt(365), 10);
		expect(scoreShift(days, days.length)).toBe(scoreShift(days, 0));
	});

	it("moves shares and costs together, but keeps the weights and returns of each day", () => {
		const days: Array<TimingDay> = [
			{ slots: [slot(0, 0.5, 0.06), slot(1, 0.5, 0.08)], cost: 0 },
			{ slots: [slot(1, 0.5, 0.1), null], cost: 0.02 },
			{ slots: [slot(0, 0.5, 0.1), slot(0, 0.25, 0.32)], cost: 0.01 },
		];
		const returns = [0.01, -0.01, 0.08];
		const mean = returns.reduce((sum, value) => sum + value, 0) / 3;
		const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 2;
		expect(scoreShift(days, 1)).toBeCloseTo((mean / Math.sqrt(variance)) * Math.sqrt(365), 10);
	});

	it("is null when the returns do not vary", () => {
		const days: Array<TimingDay> = [
			{ slots: [], cost: 0 },
			{ slots: [null], cost: 0 },
		];
		expect(scoreShift(days, 0)).toBeNull();
	});
});

describe("the shifts of the draws", () => {
	it("are unique, within bounds and the same for the same seed", () => {
		const shifts = drawShifts(2191, settings, 1) ?? [];
		expect(shifts).toHaveLength(1000);
		expect(new Set(shifts).size).toBe(1000);
		expect(Math.min(...shifts)).toBeGreaterThanOrEqual(90);
		expect(Math.max(...shifts)).toBeLessThanOrEqual(2191 - 90);
		expect(drawShifts(2191, settings, 1)).toEqual(shifts);
		expect(drawShifts(2191, settings, 2)).not.toEqual(shifts);
	});

	it("start with the published first output of the generator for seed 1", () => {
		expect(drawShifts(2191, settings, 1)?.[0]).toBe(90 + Math.floor(0.6270739405881613 * 2012));
	});

	it("use every possible shift when there are just enough, and none when there are too few", () => {
		const shifts = drawShifts(1179, settings, 1) ?? [];
		expect(shifts.toSorted((a, b) => a - b)).toEqual(
			Array.from({ length: 1000 }, (_, index) => 90 + index),
		);
		expect(drawShifts(1178, settings, 1)).toBeNull();
	});
});

function wave(day: number): number {
	return Math.sin(day * 1.7) / 20;
}

function makeDays(share: (day: number) => number): Array<TimingDay> {
	return Array.from({ length: 1200 }, (_, day) => ({
		slots: [slot(share(day), 1, wave(day)), slot(share(day), 0.5, wave(day + 0.5))],
		cost: 0,
	}));
}

describe("the comparison with random timing", () => {
	it("beats no draw when the shares never change and there are no costs", () => {
		const comparison = compareWithRandomTiming(
			makeDays(() => 5 / 9),
			settings,
			1,
			2,
		);
		expect(comparison).toMatchObject({ draws: 1000, beaten: 0 });
	});

	it("beats every draw when the shares foresee each return, and none when they are inverted", () => {
		const foresight = makeDays((day) => (wave(day) + wave(day + 0.5) / 2 > 0 ? 1 : 0));
		expect(compareWithRandomTiming(foresight, settings, 1, 2)?.beaten).toBe(1000);
		const inverted = makeDays((day) => (wave(day) + wave(day + 0.5) / 2 > 0 ? 0 : 1));
		expect(compareWithRandomTiming(inverted, settings, 1, 2)?.beaten).toBe(0);
	});

	it("states the gap to the engine", () => {
		const days = makeDays((day) => (day % 3) / 2);
		const comparison = compareWithRandomTiming(days, settings, 1, 2);
		expect(comparison?.simplifiedSharpe).toBe(scoreShift(days, 0));
		expect(comparison?.engineSharpe).toBe(2);
		expect(comparison?.sharpeGap).toBe((scoreShift(days, 0) ?? Number.NaN) - 2);
		expect(compareWithRandomTiming(days, settings, 1, null)?.sharpeGap).toBeNull();
	});

	it("beats nothing without a score", () => {
		const flat = makeDays(() => 0);
		expect(compareWithRandomTiming(flat, settings, 1, null)).toMatchObject({
			simplifiedSharpe: null,
			beaten: 0,
		});
	});
});

import { describe, expect, it } from "vite-plus/test";
import { bootstrapSharpe, drawBlocks } from "../src/bootstrap.ts";
import { sharpeRatio } from "../src/metrics.ts";
import { createRandom } from "../src/random.ts";

const settings = { draws: 1000, blockDays: 20, confidence: 0.95 };

/** Independent returns, evenly spread around `mean`. */
function noise(mean: number, seed: number, count = 1000): Array<number> {
	const random = createRandom(seed);
	return Array.from({ length: count }, () => mean + (random() - 0.5) / 10);
}

describe("the days of one draw", () => {
	it("are as many as in the period and come in blocks of neighboring days", () => {
		const days = drawBlocks(2191, 20, createRandom(1));
		expect(days).toHaveLength(2191);
		for (const [index, day] of days.entries()) {
			expect(day).toBeGreaterThanOrEqual(0);
			expect(day).toBeLessThan(2191);
			if (index % 20 !== 0) {
				expect(day).toBe(((days[index - 1] ?? Number.NaN) + 1) % 2191);
			}
		}
		const starts = days.filter((_, index) => index % 20 === 0);
		expect(new Set(starts).size).toBeGreaterThan(100);
	});

	it("start with the published first output of the generator for seed 1", () => {
		expect(drawBlocks(100, 20, createRandom(1))[0]).toBe(62);
	});
});

describe("the bootstrap intervals", () => {
	const strategy = noise(0.002, 1);
	const baseline = noise(0.001, 2);

	it("are the same for the same seed, and differ for another one", () => {
		const intervals = bootstrapSharpe(strategy, baseline, settings, 1);
		expect(bootstrapSharpe(strategy, baseline, settings, 1)).toEqual(intervals);
		expect(bootstrapSharpe(strategy, baseline, settings, 2)).not.toEqual(intervals);
	});

	it("surround the measured values, and are about as wide as theory says for independent days", () => {
		const intervals = bootstrapSharpe(strategy, baseline, settings, 1);
		const [own, other] = [sharpeRatio(strategy) ?? 0, sharpeRatio(baseline) ?? 0];
		expect(intervals.sharpe?.measured).toBe(own);
		expect(intervals.sharpeDifference?.measured).toBe(own - other);
		for (const interval of [intervals.sharpe, intervals.sharpeDifference]) {
			expect(interval?.low).toBeLessThan(interval?.measured ?? Number.NaN);
			expect(interval?.high).toBeGreaterThan(interval?.measured ?? Number.NaN);
		}
		const width = (intervals.sharpe?.high ?? 0) - (intervals.sharpe?.low ?? 0);
		const expected = 2 * 1.96 * Math.sqrt(365 / 1000);
		expect(width / expected).toBeGreaterThan(0.85);
		expect(width / expected).toBeLessThan(1.15);
	});

	it("are wider when neighboring days move together", () => {
		const daily = noise(0.002, 3, 100);
		const runs = daily.flatMap((value) => Array.from({ length: 10 }, () => value));
		const width = (blockDays: number) => {
			const { sharpe } = bootstrapSharpe(runs, runs, { ...settings, blockDays }, 1);
			return (sharpe?.high ?? 0) - (sharpe?.low ?? 0);
		};
		expect(width(20)).toBeGreaterThan(2 * width(1));
	});

	it("compare both accounts on the same days", () => {
		const shifted = strategy.map((value) => value * 2);
		const { sharpeDifference } = bootstrapSharpe(strategy, shifted, settings, 1);
		expect(sharpeDifference?.low).toBeCloseTo(0, 10);
		expect(sharpeDifference?.high).toBeCloseTo(0, 10);
	});

	it("narrow with a lower confidence", () => {
		const wide = bootstrapSharpe(strategy, baseline, settings, 1).sharpe;
		const narrow = bootstrapSharpe(strategy, baseline, { ...settings, confidence: 0.5 }, 1).sharpe;
		expect(narrow?.low).toBeGreaterThan(wide?.low ?? Number.NaN);
		expect(narrow?.high).toBeLessThan(wide?.high ?? Number.NaN);
	});

	it("are missing when a ratio is undefined or the period is not longer than one block", () => {
		const flat = strategy.map(() => 0);
		const { sharpe, sharpeDifference } = bootstrapSharpe(strategy, flat, settings, 1);
		expect(sharpe).not.toBeNull();
		expect(sharpeDifference).toBeNull();
		expect(bootstrapSharpe(noise(0, 1, 20), noise(0, 2, 20), settings, 1)).toMatchObject({
			sharpe: null,
			sharpeDifference: null,
		});
	});

	it("need returns for the same days", () => {
		expect(() => bootstrapSharpe(strategy, baseline.slice(1), settings, 1)).toThrow(/same days/u);
	});
});

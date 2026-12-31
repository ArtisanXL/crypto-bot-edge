import { describe, expect, it } from "vite-plus/test";
import { deflateSharpe, expectedLuckySharpe, sharpeProbability } from "../src/deflated-sharpe.ts";

const settings = { trialCounts: [3, 10, 50, 100] };

describe("the Sharpe ratio expected from luck alone", () => {
	it("is the registered table for 2,191 days", () => {
		const table = settings.trialCounts.map(
			(trials) => expectedLuckySharpe(1 / 2190, trials) * Math.sqrt(365),
		);
		expect(table.map((value) => value.toFixed(2))).toEqual(["0.35", "0.64", "0.93", "1.03"]);
	});

	it("matches the worked example of Bailey and López de Prado", () => {
		expect(expectedLuckySharpe(0.5 / 250, 100)).toBeCloseTo(0.1132, 4);
	});
});

describe("the probability that a Sharpe ratio is above a threshold", () => {
	it("matches the worked example of Bailey and López de Prado", () => {
		const statistics = {
			dailySharpe: 2.5 / Math.sqrt(250),
			dayCount: 1250,
			skewness: -3,
			kurtosis: 10,
		};
		const threshold = expectedLuckySharpe(0.5 / 250, 100);
		expect(sharpeProbability(statistics, threshold)).toBeCloseTo(0.9004, 4);
	});

	it("stays between 0 and 1 far from the threshold", () => {
		const statistics = { dailySharpe: 0, dayCount: 2191, skewness: 0, kurtosis: 3 };
		expect(sharpeProbability(statistics, 0)).toBeCloseTo(0.5, 12);
		expect(sharpeProbability(statistics, -2)).toBe(1);
		expect(sharpeProbability(statistics, 2)).toBe(0);
	});
});

describe("the Deflated Sharpe Ratio of a run", () => {
	const returns = [0.04, -0.02, 0.01, -0.02, 0.04, 0.01, -0.02, 0.01];

	it("describes the returns and shows one probability for each registered trial count", () => {
		const deflated = deflateSharpe([0, 0, 0, 4], [], settings);
		expect(deflated?.dayCount).toBe(4);
		expect(deflated?.skewness).toBeCloseTo(2 / Math.sqrt(3), 12);
		expect(deflated?.kurtosis).toBeCloseTo(7 / 3, 12);
		expect(deflated?.trials.map(({ count }) => count)).toEqual([3, 10, 50, 100]);
		const probabilities = deflated?.trials.map(({ probability }) => probability ?? Number.NaN);
		expect(probabilities).toEqual(probabilities?.toSorted((a, b) => b - a));
	});

	it("uses the variance across the variants only when it is above 1/(T-1)", () => {
		const close = deflateSharpe(returns, [1, 1.1, 1.2], settings);
		expect(close?.observedVariance).toBeCloseTo(0.01 / 365, 12);
		expect(close?.usedVariance).toBe(1 / 7);
		const apart = deflateSharpe(returns, [-10, 0, 10], settings);
		expect(apart?.observedVariance).toBeCloseTo(100 / 365, 12);
		expect(apart?.usedVariance).toBe(apart?.observedVariance);
	});

	it("leaves out variants without a Sharpe ratio, and has no variance with fewer than two", () => {
		expect(deflateSharpe(returns, [1, null, 1.2], settings)?.observedVariance).toBeCloseTo(
			0.02 / 365,
			12,
		);
		expect(deflateSharpe(returns, [1, null], settings)).toMatchObject({
			observedVariance: null,
			usedVariance: 1 / 7,
		});
	});

	it("is null when the returns do not vary", () => {
		expect(deflateSharpe([0, 0, 0], [1, 2], settings)).toBeNull();
	});
});

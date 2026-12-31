import { readFileSync } from "node:fs";
import { DAY_MS } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import type { DailyRecord } from "../src/metrics.ts";
import { measure } from "../src/metrics.ts";
import { parseRegistration } from "../src/registration.ts";
import type { CriterionName, JudgedResults } from "../src/verdict.ts";
import { judge } from "../src/verdict.ts";

const { criteria } = parseRegistration(
	readFileSync(new URL("../registrations/trend-basket.json", import.meta.url), "utf8"),
);

const PASSING: JudgedResults = {
	maxDrawdown: 0.1,
	sharpe: 1,
	delayedSharpe: 0.8,
	volatilityBasketSharpe: 0.7,
	beatenDraws: 990,
	recent: { netReturn: 0.1, maxDrawdown: 0.05 },
	volatilityBasketRecent: { netReturn: 0.05, maxDrawdown: 0.1 },
	instrumentProfits: ["40", "35", "25"],
};

function judgeWith(changes: Partial<JudgedResults>, missingPairs: ReadonlyArray<string> = []) {
	return judge({ ...PASSING, ...changes }, criteria, missingPairs);
}

function failedWith(changes: Partial<JudgedResults>): Array<CriterionName> {
	return judgeWith(changes).criteria.flatMap(({ criterion, result }) =>
		result === "fails" ? [criterion] : [],
	);
}

/** Largest fall of an account that starts with the first equity and closes a day at each other. */
function drawdownOf(initialEquity: number, ...equities: ReadonlyArray<number>): number {
	const days = equities.map((equity, index): DailyRecord => ({
		day: index * DAY_MS,
		decisionEquity: equity,
		lowEquity: equity,
		closeEquity: equity,
		decisionExposure: 0,
		closeExposure: 0,
		isInvested: false,
	}));
	return measure({ initialEquity, days, fills: [] })?.maxDrawdown ?? Number.NaN;
}

describe("the drawdown criterion", () => {
	it("fails at a fall of exactly 20% and holds just above it", () => {
		expect(failedWith({ maxDrawdown: drawdownOf(1000, 1100, 880) })).toEqual(["drawdown"]);
		expect(failedWith({ maxDrawdown: drawdownOf(1000, 1100, 881) })).toEqual([]);
		expect(failedWith({ maxDrawdown: drawdownOf(1000, 1000.25, 800.2) })).toEqual(["drawdown"]);
	});
});

describe("the comparison with the volatility-sized basket", () => {
	it("fails on an equal Sharpe ratio", () => {
		expect(failedWith({ sharpe: 1, volatilityBasketSharpe: 1 })).toEqual([
			"volatility-basket-sharpe",
		]);
		expect(failedWith({ sharpe: 1.01, volatilityBasketSharpe: 1 })).toEqual([]);
	});

	it.each([
		["a lower return and an equal drawdown", 0.04, 0.1, ["recent-period"]],
		["a lower return and a larger drawdown", 0.04, 0.11, ["recent-period"]],
		["a lower return and a smaller drawdown", 0.04, 0.09, []],
		["an equal return and a larger drawdown", 0.05, 0.11, []],
	])("judges the recent period with %s", (_name, netReturn, maxDrawdown, failed) => {
		expect(failedWith({ recent: { netReturn, maxDrawdown } })).toEqual(failed);
	});
});

describe("the random-timing criterion", () => {
	it("needs 950 beaten draws", () => {
		expect(failedWith({ beatenDraws: 949 })).toEqual(["random-timing"]);
		expect(failedWith({ beatenDraws: 950 })).toEqual([]);
	});
});

describe("the profit criterion", () => {
	it.each([
		["one coin with more than half", ["60", "50", "-10"], ["profit"]],
		["one coin with barely more than half", ["50.004", "49.996"], ["profit"]],
		["two coins with half each", ["50", "50"], []],
		["a total of zero", ["10", "-10"], ["profit"]],
		["a total loss", ["10", "-30"], ["profit"]],
		["no coin traded", [], ["profit"]],
	])("judges %s", (_name, instrumentProfits, failed) => {
		expect(failedWith({ instrumentProfits })).toEqual(failed);
	});
});

describe("the delay criterion", () => {
	it("allows a delay of one day to cost half of the Sharpe ratio", () => {
		expect(failedWith({ sharpe: 1, delayedSharpe: 0.5 })).toEqual([]);
		expect(failedWith({ sharpe: 1, delayedSharpe: 0.49 })).toEqual(["delay"]);
	});

	it("fails on a Sharpe ratio of zero or less, even when the delayed one is higher", () => {
		for (const sharpe of [0, -0.5]) {
			expect(failedWith({ sharpe, delayedSharpe: 1, volatilityBasketSharpe: -1 })).toEqual([
				"delay",
			]);
		}
	});
});

describe("a missing or non-finite value", () => {
	const recent = { netReturn: 0.1, maxDrawdown: 0.05 };

	it.each<[string, (value: number | null) => Partial<JudgedResults>, Array<CriterionName>]>([
		["drawdown", (value) => ({ maxDrawdown: value }), ["drawdown"]],
		["Sharpe ratio", (value) => ({ sharpe: value }), ["volatility-basket-sharpe", "delay"]],
		["delayed Sharpe ratio", (value) => ({ delayedSharpe: value }), ["delay"]],
		[
			"basket Sharpe ratio",
			(value) => ({ volatilityBasketSharpe: value }),
			["volatility-basket-sharpe"],
		],
		["number of beaten draws", (value) => ({ beatenDraws: value }), ["random-timing"]],
		[
			"recent return",
			(value) => ({ recent: value === null ? null : { ...recent, netReturn: value } }),
			["recent-period"],
		],
		[
			"recent drawdown of the basket",
			(value) => ({
				volatilityBasketRecent: value === null ? null : { ...recent, maxDrawdown: value },
			}),
			["recent-period"],
		],
		[
			"profit",
			(value) => ({ instrumentProfits: ["10", "10", String(value ?? Number.NaN)] }),
			["profit"],
		],
	])("fails the criteria that need the %s", (_name, change, failed) => {
		for (const value of [null, Number.NaN, Infinity, -Infinity]) {
			expect(failedWith(change(value)), String(value)).toEqual(failed);
		}
	});
});

describe("the outcome", () => {
	it("is a pass only when all six criteria hold", () => {
		expect(judgeWith({})).toMatchObject({ outcome: "pass", missingDelistedPairs: [] });
		expect(judgeWith({}).criteria).toHaveLength(6);
		expect(judgeWith({ beatenDraws: 949 }).outcome).toBe("fail");
	});

	it("is inconclusive instead of a pass, but never instead of a fail, without delisted pairs", () => {
		expect(judgeWith({}, ["LUNAUSDT"])).toMatchObject({
			outcome: "inconclusive: survivorship bias",
			missingDelistedPairs: ["LUNAUSDT"],
		});
		expect(judgeWith({ beatenDraws: 949 }, ["LUNAUSDT"]).outcome).toBe("fail");
	});

	it("shows the value, the threshold and the result of every criterion", () => {
		const changes = { sharpe: 1, delayedSharpe: 0.4, instrumentProfits: ["60", "50", "-10"] };
		expect(judgeWith(changes).criteria).toEqual([
			{
				criterion: "drawdown",
				needs: "all",
				checks: [{ measure: "maxDrawdown", value: 0.1, needed: "<", threshold: 0.2, holds: true }],
				result: "holds",
			},
			{
				criterion: "volatility-basket-sharpe",
				needs: "all",
				checks: [{ measure: "sharpe", value: 1, needed: ">", threshold: 0.7, holds: true }],
				result: "holds",
			},
			{
				criterion: "random-timing",
				needs: "all",
				checks: [{ measure: "beatenDraws", value: 990, needed: ">=", threshold: 950, holds: true }],
				result: "holds",
			},
			{
				criterion: "recent-period",
				needs: "any",
				checks: [
					{ measure: "netReturn", value: 0.1, needed: ">=", threshold: 0.05, holds: true },
					{ measure: "maxDrawdown", value: 0.05, needed: "<", threshold: 0.1, holds: true },
				],
				result: "holds",
			},
			{
				criterion: "profit",
				needs: "all",
				checks: [
					{ measure: "netProfit", value: 100, needed: ">", threshold: 0, holds: true },
					{
						measure: "largestInstrumentShare",
						value: 0.6,
						needed: "<=",
						threshold: 0.5,
						holds: false,
					},
				],
				result: "fails",
			},
			{
				criterion: "delay",
				needs: "all",
				checks: [
					{ measure: "sharpe", value: 1, needed: ">", threshold: 0, holds: true },
					{ measure: "delayedSharpe", value: 0.4, needed: ">=", threshold: 0.5, holds: false },
				],
				result: "fails",
			},
		]);
	});
});

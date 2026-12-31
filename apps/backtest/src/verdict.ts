import { Decimal } from "@crypto-bot-edge/core";
import type { PeriodMetrics } from "./metrics.ts";
import type { Registration } from "./registration.ts";

type RecentResults = Pick<PeriodMetrics, "netReturn" | "maxDrawdown">;

/**
 * What the criteria are checked on. Rates are fractions, and null is a missing value. All
 * runs are at the deciding cost.
 */
export interface JudgedResults {
	maxDrawdown: number | null;
	sharpe: number | null;
	/** Of the run with every target one day late. */
	delayedSharpe: number | null;
	volatilityBasketSharpe: number | null;
	/** Random-timing draws with a lower Sharpe ratio. */
	beatenDraws: number | null;
	/** From the registered start of the recent period on, with equity and peak rebased. */
	recent: RecentResults | null;
	volatilityBasketRecent: RecentResults | null;
	/** Net profit of every instrument ever traded, as decimal strings in USDT. */
	instrumentProfits: ReadonlyArray<string>;
}

export type CriterionName =
	| "drawdown"
	| "volatility-basket-sharpe"
	| "random-timing"
	| "recent-period"
	| "profit"
	| "delay";

const COMPARISONS = {
	"<": (value: number, threshold: number) => value < threshold,
	"<=": (value: number, threshold: number) => value <= threshold,
	">": (value: number, threshold: number) => value > threshold,
	">=": (value: number, threshold: number) => value >= threshold,
};

/** One comparison: it holds when `value needed threshold` is true. */
export interface Check {
	measure: string;
	/** Null when missing or not finite, which fails the whole criterion. */
	value: number | null;
	needed: keyof typeof COMPARISONS;
	/** A registered value, or one from another run. Null like `value`. */
	threshold: number | null;
	holds: boolean;
}

export interface Criterion {
	criterion: CriterionName;
	/** How many of the checks must hold. */
	needs: "all" | "any";
	checks: Array<Check>;
	result: "holds" | "fails";
}

export interface Verdict {
	/** In the order of the spec. */
	criteria: Array<Criterion>;
	/** Registered delisted pairs that the dataset lacks or that end early in it. */
	missingDelistedPairs: ReadonlyArray<string>;
	outcome: "pass" | "fail" | "inconclusive: survivorship bias";
}

function toFinite(value: number | null | undefined): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function check(
	measure: string,
	measured: number | null | undefined,
	needed: Check["needed"],
	limit: number | null | undefined,
): Check {
	const value = toFinite(measured);
	const threshold = toFinite(limit);
	const holds = value !== null && threshold !== null && COMPARISONS[needed](value, threshold);
	return { measure, value, needed, threshold, holds };
}

function decide(
	criterion: CriterionName,
	needs: Criterion["needs"],
	checks: Array<Check>,
): Criterion {
	const isComplete = checks.every(({ value, threshold }) => value !== null && threshold !== null);
	const holds =
		needs === "all" ? checks.every((item) => item.holds) : checks.some((item) => item.holds);
	return { criterion, needs, checks, result: isComplete && holds ? "holds" : "fails" };
}

/** The share is a fraction of the total, or null without a total profit. */
function summarizeProfits(profits: ReadonlyArray<string>) {
	const amounts = profits.map((profit) => new Decimal(profit));
	const total = amounts.reduce((sum, amount) => sum.plus(amount), new Decimal(0));
	return {
		netProfit: total.toNumber(),
		largestShare: total.gt(0)
			? Decimal.max(...amounts)
					.div(total)
					.toNumber()
			: null,
	};
}

/**
 * Checks the registered criteria. All must hold for a pass, and a pass becomes inconclusive while
 * delisted pairs are missing.
 */
export function judge(
	results: JudgedResults,
	criteria: Registration["criteria"],
	missingDelistedPairs: ReadonlyArray<string>,
): Verdict {
	const {
		maxDrawdown,
		sharpe,
		delayedSharpe,
		volatilityBasketSharpe,
		recent,
		volatilityBasketRecent,
	} = results;
	const { netProfit, largestShare } = summarizeProfits(results.instrumentProfits);
	const minDelayedSharpe = sharpe === null ? null : sharpe * criteria.minDelayedSharpeShare.value;
	const decided = [
		decide("drawdown", "all", [check("maxDrawdown", maxDrawdown, "<", criteria.maxDrawdown.value)]),
		decide("volatility-basket-sharpe", "all", [
			check("sharpe", sharpe, ">", volatilityBasketSharpe),
		]),
		decide("random-timing", "all", [
			check("beatenDraws", results.beatenDraws, ">=", criteria.minBeatenDraws.value),
		]),
		decide("recent-period", "any", [
			check("netReturn", recent?.netReturn, ">=", volatilityBasketRecent?.netReturn),
			check("maxDrawdown", recent?.maxDrawdown, "<", volatilityBasketRecent?.maxDrawdown),
		]),
		decide("profit", "all", [
			check("netProfit", netProfit, ">", Number(criteria.minNetProfit.value)),
			check("largestInstrumentShare", largestShare, "<=", criteria.maxInstrumentProfitShare.value),
		]),
		decide("delay", "all", [
			check("sharpe", sharpe, ">", criteria.minSharpe.value),
			check("delayedSharpe", delayedSharpe, ">=", minDelayedSharpe),
		]),
	];
	const passes = decided.every(({ result }) => result === "holds");
	const passOutcome = missingDelistedPairs.length > 0 ? "inconclusive: survivorship bias" : "pass";
	return { criteria: decided, missingDelistedPairs, outcome: passes ? passOutcome : "fail" };
}

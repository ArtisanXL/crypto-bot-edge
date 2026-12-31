import type { Strategy, TradingAccountConfig } from "@crypto-bot-edge/core";
import { DAY_MS, Decimal, parseTradingAccountConfig, utcDay } from "@crypto-bot-edge/core";
import { findMissingPairs } from "./archive-coverage.ts";
import type { BacktestResult, Simulation } from "./backtest.ts";
import { simulate } from "./backtest.ts";
import type { Baseline } from "./baselines.ts";
import { createBaselines } from "./baselines.ts";
import type { BootstrapIntervals } from "./bootstrap.ts";
import { bootstrapSharpe } from "./bootstrap.ts";
import type { Dataset } from "./dataset.ts";
import type { DeflatedSharpe } from "./deflated-sharpe.ts";
import { deflateSharpe } from "./deflated-sharpe.ts";
import type { PeriodMetrics } from "./metrics.ts";
import { dailyReturns, measure } from "./metrics.ts";
import type { RandomTiming } from "./random-timing.ts";
import { compareWithRandomTiming } from "./random-timing.ts";
import type { CommittedRun } from "./registered-run.ts";
import { checkRegisteredRun } from "./registered-run.ts";
import type { Registration } from "./registration.ts";
import { createTimingDays, recordDecisions } from "./timing-days.ts";
import type { Variant, VariantSettings } from "./variants.ts";
import {
	createInformationalVariants,
	createPrimaryVariant,
	selectDistinctVariants,
} from "./variants.ts";
import type { Verdict } from "./verdict.ts";
import { judge } from "./verdict.ts";

export interface ReportInput {
	dataset: Dataset;
	/** Hash of the dataset file, in hexadecimal. */
	datasetSha256: string;
	registration: Registration;
	/** The code that runs the backtest, and what real data must match. */
	committed: CommittedRun;
	/** UTC epoch ms at 00:00 UTC, inclusive. */
	from: number;
	/** UTC epoch ms at 00:00 UTC, exclusive. */
	to: number;
}

interface RunSettings {
	/** Fee, half-spread and slippage together, as a fraction of the traded value. */
	costPerSide: number;
	/** Whole days by which every target is late. */
	delayDays: number;
	config: TradingAccountConfig;
}

interface RunOutcome extends RunSettings {
	result: BacktestResult;
	/**
	 * The part from the registered start of the recent period on, with equity and peak rebased.
	 * Null when the run ends before it.
	 */
	recent: PeriodMetrics | null;
}

export interface RunReport extends VariantSettings, RunOutcome {
	variant: Variant["variant"];
}

export interface BaselineReport extends Omit<RunOutcome, "config"> {
	baseline: Baseline["baseline"];
	/** The instruments held, or null when the universe is reselected monthly like the primary's. */
	fixedUniverse: Baseline["fixedUniverse"];
	/** Smallest order value for every instrument, in USDT. */
	orderMinimum: string;
	/** Without the strategy, because `baseline` names it. */
	config: Omit<TradingAccountConfig, "strategy">;
}

export interface Report {
	data: { kind: Dataset["kind"]; source: string; sha256: string };
	/** Commit of the code, followed by `-dirty` when files differed from it. */
	codeVersion: string;
	registration: string;
	/** Both days are included, as `YYYY-MM-DD` in UTC. */
	period: { firstDay: string; lastDay: string };
	seed: number;
	/** The registered one, in USDT and the same for every instrument. */
	orderMinimum: string;
	/** Different strategy rules tried. Other costs, the delay and the order minimum do not count. */
	variantsTried: number;
	/** For every run. A breach of the drawdown limit is only recorded. */
	drawdownLimitEnforced: false;
	/** The primary variant. Only the run at the deciding cost without a delay is judged. */
	runs: Array<RunReport>;
	/** Other variants at the deciding cost. They are for information and never affect the outcome. */
	informationalRuns: Array<RunReport>;
	/** Other strategies to compare with, at the deciding cost and without a daily loss limit. */
	baselines: Array<BaselineReport>;
	/**
	 * How many randomly shifted versions the judged run beats. Null when the period has fewer possible
	 * shifts than registered draws.
	 */
	randomTiming: RandomTiming | null;
	/**
	 * Intervals for the Sharpe ratio of the judged run, and for its difference to the
	 * volatility-sized basket. For information only.
	 */
	bootstrap: BootstrapIntervals;
	/**
	 * Of the judged run, for each registered number of trials. Null when it has no Sharpe ratio. For
	 * information only.
	 */
	deflatedSharpe: DeflatedSharpe | null;
	/** Of the judged run, by the registered criteria. Means nothing for made-up prices. */
	verdict: Verdict;
}

/** The account of the registered trend basket. The drawdown limit is off in every backtest. */
export function createTrendBasketConfig(
	registration: Registration,
	costPerSide: number,
): TradingAccountConfig {
	const { initialCash, costPerSide: costs } = registration;
	return parseTradingAccountConfig({
		id: "trend-basket-backtest",
		mode: "paper",
		strategy: { kind: "trend-basket" },
		risk: { maxUnpricedWeight: "0.2" },
		execution: { minTradeWeight: "0", driftBand: "0.2" },
		paper: {
			initialCash: initialCash.value,
			feeRate: new Decimal(costs.fee).toString(),
			slippageRate: new Decimal(costPerSide).minus(costs.fee).toString(),
		},
	});
}

async function runStrategy(
	{ dataset, registration, from, to }: ReportInput,
	strategy: Strategy,
	orderMinimum: string,
	{ costPerSide, delayDays, config }: RunSettings,
): Promise<{ outcome: RunOutcome; history: Simulation["history"] }> {
	const { result, history } = await simulate(
		{ config, dataset, orderMinimum, from, to, delayDays, isRegisteredRun: true },
		strategy,
	);
	const recentFrom = Date.parse(registration.criteria.recentPeriodFrom.value);
	const recent = measure(history, { from: recentFrom });
	return { outcome: { costPerSide, delayDays, config, result, recent }, history };
}

async function runVariant(
	input: ReportInput,
	{ strategy, ...variant }: Variant,
	{ costPerSide, delayDays }: Pick<RunReport, "costPerSide" | "delayDays">,
): Promise<{ report: RunReport; history: Simulation["history"] }> {
	const config = createTrendBasketConfig(input.registration, costPerSide);
	const settings = { costPerSide, delayDays, config };
	const { outcome, history } = await runStrategy(input, strategy, variant.orderMinimum, settings);
	return { report: { ...variant, ...outcome }, history };
}

/** Runs the primary variant as it is judged, and compares it with random timing. */
async function runJudged(
	input: ReportInput,
	primary: Variant,
): Promise<{ report: RunReport; returns: Array<number>; randomTiming: RandomTiming | null }> {
	const { dataset, registration } = input;
	const { strategy, decisions } = recordDecisions(primary.strategy, primary.lookbacks.length);
	const { report, history } = await runVariant(
		input,
		{ ...primary, strategy },
		{ costPerSide: registration.costPerSide.deciding, delayDays: 0 },
	);
	const randomTiming = compareWithRandomTiming(
		await createTimingDays(dataset, decisions, history),
		registration.randomTiming,
		registration.seed.value,
		report.result.sharpe,
	);
	return { report, returns: dailyReturns(history), randomTiming };
}

async function runBaselines(
	input: ReportInput,
): Promise<Array<{ report: BaselineReport; returns: Array<number> }>> {
	const { dataset, registration, from } = input;
	const costPerSide = registration.costPerSide.deciding;
	const orderMinimum = registration.orderMinimum.value;
	const primaryConfig = createTrendBasketConfig(registration, costPerSide);
	const runs: Array<{ report: BaselineReport; returns: Array<number> }> = [];
	for (const { strategy, config, ...baseline } of createBaselines(dataset, primaryConfig, from)) {
		const settings = { costPerSide, delayDays: 0, config };
		const { outcome, history } = await runStrategy(input, strategy, orderMinimum, settings);
		const { strategy: _, ...account } = config;
		const report = { ...baseline, orderMinimum, ...outcome, config: account };
		runs.push({ report, returns: dailyReturns(history) });
	}
	return runs;
}

/**
 * Runs the primary variant at every registered cost, and once more at the deciding cost with all
 * targets one day late. Compares the run at the deciding cost with random timing. Then runs each
 * informational variant and each baseline at the deciding cost, and states how much luck could
 * explain the judged run, and ends in the verdict on it.
 * The same input always gives the same report. Throws before any run when real data does not match
 * the committed registration and dataset record.
 */
export async function createReport(input: ReportInput): Promise<Report> {
	checkRegisteredRun(input);
	const { dataset, registration, committed, from, to } = input;
	const { deciding, informational } = registration.costPerSide;
	const primary = createPrimaryVariant(registration);
	const { report: judged, returns, randomTiming } = await runJudged(input, primary);
	const undelayed = [judged];
	for (const costPerSide of informational) {
		undelayed.push((await runVariant(input, primary, { costPerSide, delayDays: 0 })).report);
	}
	const delayed = await runVariant(input, primary, { costPerSide: deciding, delayDays: 1 });
	const runs = [...undelayed.toSorted((a, b) => a.costPerSide - b.costPerSide), delayed.report];
	const informationalRuns: Array<RunReport> = [];
	for (const variant of createInformationalVariants(dataset, registration, from)) {
		const { report } = await runVariant(input, variant, { costPerSide: deciding, delayDays: 0 });
		informationalRuns.push(report);
	}
	const distinctVariants = selectDistinctVariants([judged, ...informationalRuns]);
	const baselines = await runBaselines(input);
	const volatilityBasket = baselines.find(({ report }) => report.baseline === "volatility-basket");
	if (!volatilityBasket) {
		throw new Error("The report needs the volatility-sized basket");
	}
	return {
		data: { kind: dataset.kind, source: dataset.source, sha256: input.datasetSha256 },
		codeVersion: committed.commit + (committed.isDirty ? "-dirty" : ""),
		registration: registration.id,
		period: {
			firstDay: utcDay(from),
			lastDay: utcDay(to - DAY_MS),
		},
		seed: registration.seed.value,
		orderMinimum: registration.orderMinimum.value,
		variantsTried: distinctVariants.length,
		drawdownLimitEnforced: false,
		runs,
		informationalRuns,
		baselines: baselines.map(({ report }) => report),
		randomTiming,
		bootstrap: bootstrapSharpe(
			returns,
			volatilityBasket.returns,
			registration.bootstrap,
			registration.seed.value,
		),
		deflatedSharpe: deflateSharpe(
			returns,
			distinctVariants.map(({ result }) => result.sharpe),
			registration.deflatedSharpe,
		),
		verdict: judge(
			{
				maxDrawdown: judged.result.maxDrawdown,
				sharpe: judged.result.sharpe,
				delayedSharpe: delayed.report.result.sharpe,
				basketSharpe: volatilityBasket.report.result.sharpe,
				beatenDraws: randomTiming?.beaten ?? null,
				recent: judged.recent,
				basketRecent: volatilityBasket.report.recent,
				instrumentProfits: Object.values(judged.result.byInstrument).map(
					({ netProfit }) => netProfit,
				),
			},
			registration.criteria,
			findMissingPairs(dataset, registration.delistedPairs),
		),
	};
}

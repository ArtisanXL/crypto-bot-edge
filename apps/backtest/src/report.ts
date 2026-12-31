import type { TradingAccountConfig } from "@crypto-bot-edge/core";
import { DAY_MS, Decimal, parseTradingAccountConfig, utcDay } from "@crypto-bot-edge/core";
import type { BacktestResult } from "./backtest.ts";
import { simulate } from "./backtest.ts";
import type { Dataset } from "./dataset.ts";
import type { PeriodMetrics } from "./metrics.ts";
import { measure } from "./metrics.ts";
import type { Registration } from "./registration.ts";

export interface ReportInput {
	dataset: Dataset;
	/** Hash of the dataset file, in hexadecimal. */
	datasetSha256: string;
	/** Commit of the code that runs the backtest. */
	codeVersion: string;
	registration: Registration;
	/** UTC epoch ms at 00:00 UTC, inclusive. */
	from: number;
	/** UTC epoch ms at 00:00 UTC, exclusive. */
	to: number;
}

export interface RunReport {
	/** Fee, half-spread and slippage together, as a fraction of the traded value. */
	costPerSide: number;
	/** Whole days by which every target is late. */
	delayDays: number;
	config: TradingAccountConfig;
	result: BacktestResult;
	/**
	 * The part from the registered start of the recent period on, with equity and peak rebased.
	 * Null when the run ends before it.
	 */
	recent: PeriodMetrics | null;
}

export interface Report {
	data: { kind: Dataset["kind"]; source: string; sha256: string };
	codeVersion: string;
	registration: string;
	/** Both days are included, as `YYYY-MM-DD` in UTC. */
	period: { firstDay: string; lastDay: string };
	seed: number;
	/** In USDT, the same for every instrument. */
	orderMinimum: string;
	/** Different strategy rules tried. Other costs and the delay do not count. */
	variantsTried: number;
	/** The daily loss limit is always enforced. A breach of the drawdown limit is only recorded. */
	drawdownLimitEnforced: false;
	runs: Array<RunReport>;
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

/**
 * Runs the primary variant at every registered cost, and once more at the deciding cost with all
 * targets one day late. The same input always gives the same report.
 */
export async function createReport(input: ReportInput): Promise<Report> {
	const { dataset, registration, from, to } = input;
	const { deciding, informational } = registration.costPerSide;
	const costs = [deciding, ...informational].toSorted((a, b) => a - b);
	const variants = [
		...costs.map((costPerSide) => ({ costPerSide, delayDays: 0 })),
		{ costPerSide: deciding, delayDays: 1 },
	];
	const runs: Array<RunReport> = [];
	for (const { costPerSide, delayDays } of variants) {
		const config = createTrendBasketConfig(registration, costPerSide);
		const { result, history } = await simulate({
			config,
			dataset,
			orderMinimum: registration.orderMinimum.value,
			from,
			to,
			delayDays,
		});
		const recentFrom = Date.parse(registration.criteria.recentPeriodFrom.value);
		const recent = measure(history, { from: recentFrom });
		runs.push({ costPerSide, delayDays, config, result, recent });
	}
	return {
		data: { kind: dataset.kind, source: dataset.source, sha256: input.datasetSha256 },
		codeVersion: input.codeVersion,
		registration: registration.id,
		period: {
			firstDay: utcDay(from),
			lastDay: utcDay(to - DAY_MS),
		},
		seed: registration.seed.value,
		orderMinimum: registration.orderMinimum.value,
		variantsTried: 1,
		drawdownLimitEnforced: false,
		runs,
	};
}

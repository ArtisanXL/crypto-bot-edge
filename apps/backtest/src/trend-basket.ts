import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Clock, Strategy, TradingAccountConfigInput } from "@crypto-bot-edge/core";
import {
	createStrategy,
	DAY_MS,
	parseTradingAccountConfig,
	tradingAccountConfigSchema,
} from "@crypto-bot-edge/core";
import type { Point, Simulation } from "./backtest.ts";
import {
	createBuyAndHoldStrategy,
	simulate,
	summarizeCurve,
	withoutRiskLimits,
} from "./backtest.ts";
import { DAILY_TICKS, datasetSchema, HistoricalMarketData, withDelistings } from "./history.ts";
import { runTimingTest } from "./random-timing.ts";
import { createVolatilitySizedStrategy, delayedByOneCandle } from "./research-strategies.ts";
import { blockBootstrapInterval, sharpeRatio } from "./statistics.ts";

const FEE_RATE = 0.001;
const BASE_COST = 0.002;
const SEED = 1;
const DRAWS = 1000;
const BLOCK_DAYS = 20;
/** Last day covered by the paper that the rules come from is 2025-03-19. */
const AFTER_PAPER = "2025-04-01";
const SLOW_LOOKBACKS = [20, 30, 60, 90, 150, 250, 360];

const { values } = parseArgs({
	options: {
		data: { type: "string", default: "data/trend-basket.json" },
		from: { type: "string", default: "2021-01-01" },
	},
});
const file = readFileSync(values.data);
const dataset = datasetSchema.parse(JSON.parse(file.toString("utf8")));
const instruments = dataset.instruments.map((item) => item.id);
const from = Date.parse(`${values.from}T00:00:00Z`);
const to = Math.max(...dataset.instruments.map((item) => item.candles.at(-1)?.[0] ?? 0)) + DAY_MS;

function git(...args: Array<string>): string {
	return execFileSync("git", args, { encoding: "utf8" }).trim();
}

type TrendBasketInput = Extract<TradingAccountConfigInput["strategy"], { kind: "trend-basket" }>;

/** `costRate` is the total cost per side: a 0.1% fee, and the rest as half-spread and slippage. */
function createOptions(
	strategy: Partial<TrendBasketInput> = {},
	costRate = BASE_COST,
	initialCash = "10000",
) {
	const config = parseTradingAccountConfig({
		id: "backtest",
		mode: "paper",
		strategy: { kind: "trend-basket", instruments, ...strategy },
		risk: {},
		execution: { minTradeWeight: "0.001" },
		paper: {
			initialCash,
			feeRate: String(FEE_RATE),
			slippageRate: (costRate - FEE_RATE).toFixed(6),
		},
	});
	return {
		config,
		createMarketData: (clock: Clock) => new HistoricalMarketData(dataset, clock),
		tickOffsets: DAILY_TICKS,
		from,
		to,
	};
}

type Options = ReturnType<typeof createOptions>;

function listed(strategy: Strategy): Strategy {
	return withDelistings(strategy, dataset, to);
}

async function runTrend(options: Options, wrap = (strategy: Strategy) => strategy) {
	return simulate(options, listed(wrap(createStrategy(options.config.strategy))));
}

async function runBenchmark(strategy: Strategy) {
	return simulate(withoutRiskLimits(createOptions()), listed(strategy));
}

function closingPoints(curve: ReadonlyArray<Point>): Array<Point> {
	return [...new Map(curve.map((point) => [point.day, point])).values()];
}

function dailyReturns({ curve }: Simulation, initialEquity = 10_000): Array<number> {
	const equity = [initialEquity, ...closingPoints(curve).map((point) => point.equity)];
	return equity.slice(1).map((value, index) => value / (equity[index] ?? Number.NaN) - 1);
}

function summarizePeriod(simulation: Simulation, start: string, end: string) {
	const before = simulation.curve.findLast((point) => point.day < start)?.equity ?? 10_000;
	const points = simulation.curve.filter((point) => point.day >= start && point.day < end);
	return points.length > 0 ? summarizeCurve(points, before) : null;
}

function describe(simulation: Simulation) {
	const { summary } = simulation;
	const years = (to - from) / DAY_MS / 365;
	const cagr = (1 + summary.netReturn) ** (1 / years) - 1;
	const returns = dailyReturns(simulation);
	const downside = Math.sqrt(
		returns.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / returns.length,
	);
	const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
	const lastDay = new Date(to).toISOString().slice(0, 10);
	const calendarYears = [...new Set(simulation.curve.map((point) => point.day.slice(0, 4)))];
	return {
		...summary,
		cagr,
		calmar: cagr / summary.maxDrawdown,
		sortino: (mean / downside) * Math.sqrt(365),
		untilPaper: summarizePeriod(simulation, "2021-01-01", AFTER_PAPER),
		afterPaper: summarizePeriod(simulation, AFTER_PAPER, lastDay),
		returnByYear: Object.fromEntries(
			calendarYears.map((year) => [
				year,
				summarizePeriod(simulation, `${year}-01-01`, `${Number(year) + 1}-01-01`)?.netReturn,
			]),
		),
		profitByInstrument: simulation.profitByInstrument,
	};
}

/** Weights and open-to-open returns by execution day, for the timing test. */
function timingInput(simulation: Simulation) {
	const market = new Map(
		dataset.instruments.map((item) => [
			item.id,
			new Map(item.candles.map((candle) => [candle[0], candle[1]])),
		]),
	);
	const cycles = simulation.cycles.filter(
		(cycle) => cycle.candleOpenTime !== null && cycle.candleOpenTime + 2 * DAY_MS < to,
	);
	return {
		weights: cycles.map((cycle) => instruments.map((id) => cycle.targets[id] ?? 0)),
		returns: cycles.map((cycle) =>
			instruments.map((id) => {
				const opens = market.get(id);
				const day = (cycle.candleOpenTime ?? 0) + DAY_MS;
				const open = opens?.get(day);
				const next = opens?.get(day + DAY_MS);
				return open && next ? next / open - 1 : 0;
			}),
		),
		costRate: BASE_COST,
		draws: DRAWS,
		seed: SEED,
	};
}

const primaryOptions = createOptions();
const primary = await runTrend(primaryOptions);
const basketOptions = tradingAccountConfigSchema.shape.strategy.parse({
	kind: "trend-basket",
	instruments,
});
if (basketOptions.kind !== "trend-basket") {
	throw new Error("Expected a trend basket");
}
const volatilitySized = await runBenchmark(createVolatilitySizedStrategy(basketOptions));
const delayed = await runTrend(primaryOptions, delayedByOneCandle);

const primaryReturns = dailyReturns(primary);
const benchmarkReturns = dailyReturns(volatilitySized);
const pick = (series: ReadonlyArray<number>, rows: ReadonlyArray<number>) =>
	rows.map((row) => series[row] ?? 0);
const bootstrap = {
	length: primaryReturns.length,
	blockLength: BLOCK_DAYS,
	draws: DRAWS,
	seed: SEED,
};
const timing = runTimingTest(timingInput(primary));

const main = describe(primary);
const benchmark = describe(volatilitySized);
const late = describe(delayed);
const profits = Object.values(main.profitByInstrument);
const totalProfit = profits.reduce((sum, value) => sum + value, 0);

const report = {
	codeVersion: git("rev-parse", "HEAD") + (git("status", "--porcelain") ? "-dirty" : ""),
	data: {
		sha256: createHash("sha256").update(file).digest("hex"),
		source: dataset.source,
		fetchedAt: dataset.fetchedAt,
		selection: dataset.selection,
		instruments: dataset.instruments.map((item) => ({
			id: item.id,
			lastDay: new Date(item.candles.at(-1)?.[0] ?? 0).toISOString().slice(0, 10),
			filledDays: item.filledDays,
		})),
	},
	period: { from: values.from, to: new Date(to).toISOString().slice(0, 10) },
	seed: SEED,
	config: primaryOptions.config,
	primary: main,
	primaryAtOtherCosts: {
		"10bps": describe(await runTrend(createOptions({}, 0.001))),
		"40bps": describe(await runTrend(createOptions({}, 0.004))),
	},
	primaryWithOtherCapital: {
		"200": (await runTrend(createOptions({}, BASE_COST, "200"))).summary,
		"1000": (await runTrend(createOptions({}, BASE_COST, "1000"))).summary,
	},
	slowLookbacks: describe(await runTrend(createOptions({ lookbacks: SLOW_LOOKBACKS }))),
	oneDayLate: late,
	benchmarks: {
		bitcoin: describe(
			await runBenchmark(createBuyAndHoldStrategy({ universe: ["BTC-USDT"], interval: "1d" })),
		),
		equalWeightBasket: describe(
			await runBenchmark(createBuyAndHoldStrategy({ universe: instruments, interval: "1d" })),
		),
		volatilitySized: benchmark,
		single20Day: describe(await runTrend(createOptions({ lookbacks: [20] }))),
	},
	timing,
	bootstrap95: {
		sharpe: blockBootstrapInterval({
			...bootstrap,
			statistic: (rows) => sharpeRatio(pick(primaryReturns, rows)),
		}),
		sharpeMinusVolatilitySized: blockBootstrapInterval({
			...bootstrap,
			statistic: (rows) =>
				sharpeRatio(pick(primaryReturns, rows)) - sharpeRatio(pick(benchmarkReturns, rows)),
		}),
	},
	/** True means that the criterion for stopping was met. */
	killCriteria: {
		sharpeNotAboveVolatilitySized: (main.sharpe ?? 0) <= (benchmark.sharpe ?? 0),
		beatsFewerThan95PercentOfRandomTimings: timing.beatenShare < 0.95,
		worseAndNotSaferAfterPaper:
			(main.afterPaper?.netReturn ?? 0) < (benchmark.afterPaper?.netReturn ?? 0) &&
			(main.afterPaper?.maxDrawdown ?? 1) >= (benchmark.afterPaper?.maxDrawdown ?? 1),
		oneCoinAboveHalfOfProfit: totalProfit <= 0 || Math.max(...profits) > totalProfit / 2,
		delayRemovesHalfOfSharpe: (late.sharpe ?? 0) < (main.sharpe ?? 0) / 2,
	},
};
console.log(JSON.stringify(report, null, 2));

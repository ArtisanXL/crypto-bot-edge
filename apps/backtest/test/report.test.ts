import { readFileSync } from "node:fs";
import { DAY_MS } from "@crypto-bot-edge/core";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { datasetSchema } from "../src/dataset.ts";
import { parseRegistration } from "../src/registration.ts";
import type { Report, RunReport } from "../src/report.ts";
import { createReport } from "../src/report.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const committed = {
	commit: "def",
	isDirty: false,
	registration: read("../registrations/trend-basket.json"),
	datasetRecord: null,
};
const input = {
	dataset: datasetSchema.parse(JSON.parse(read("../fixtures/made-up-trends.json"))),
	datasetSha256: "abc",
	committed,
	registration: parseRegistration(read("../registrations/trend-basket.json")),
	from: Date.UTC(2024, 6, 1),
	to: Date.UTC(2025, 6, 1),
};

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const fullReport = createReport(input);

describe("the report on the primary variant", () => {
	let report: Report;
	beforeAll(async () => {
		report = await fullReport;
	});

	it("covers three costs per side, and a run with every target one day late", () => {
		expect(
			report.runs.map(({ costPerSide, delayDays, config }) => [
				costPerSide,
				delayDays,
				config.paper.feeRate.toString(),
				config.paper.slippageRate.toString(),
			]),
		).toEqual([
			[0.001, 0, "0.001", "0"],
			[0.002, 0, "0.001", "0.001"],
			[0.004, 0, "0.001", "0.003"],
			[0.002, 1, "0.001", "0.001"],
		]);
		const [cheap, deciding, expensive] = report.runs.map(({ result }) => result.netReturn);
		expect(cheap).toBeGreaterThan(deciding ?? Number.NaN);
		expect(deciding).toBeGreaterThan(expensive ?? Number.NaN);
	});

	it("states what is needed to repeat it", () => {
		expect(report).toMatchObject({
			data: { kind: "fixture", sha256: "abc" },
			codeVersion: "def",
			registration: "trend-basket",
			period: { firstDay: "2024-07-01", lastDay: "2025-06-30" },
			seed: 1,
			orderMinimum: "5",
			variantsTried: 3,
			drawdownLimitEnforced: false,
		});
		for (const { config } of report.runs) {
			expect(config.strategy.kind).toBe("trend-basket");
			expect(config.paper.initialCash.toString()).toBe("1000");
			expect(config.risk.maxDailyLoss.toString()).toBe("0.03");
		}
	});

	it("shows every year, every coin and the recent period", () => {
		for (const { result, recent } of report.runs) {
			expect(Object.keys(result.byYear)).toEqual(["2024", "2025"]);
			expect(recent).toMatchObject({ firstDay: "2025-04-01", lastDay: "2025-06-30" });
			const coins = Object.values(result.byInstrument);
			expect(coins).toHaveLength(5);
			const profit = coins.reduce((sum, { netProfit }) => sum + Number(netProfit), 0);
			expect(Math.abs(profit - (Number(result.finalEquity) - 1000))).toBeLessThan(0.05);
			expect(coins.reduce((sum, { tradeCount }) => sum + tradeCount, 0)).toBe(result.tradeCount);
		}
	});

	it("counts the days on which a coin was frozen or halted", () => {
		const days = report.runs.map(({ result }) => [result.frozenDays, result.haltedDays]);
		expect(days).toEqual([
			[3 + 7, 4 + 8],
			[3 + 7, 4 + 8],
			[3 + 7, 4 + 8],
			[3 + 6, 4 + 8],
		]);
	});
});

describe("the informational variants", () => {
	let report: Report;
	let primary: RunReport | undefined;
	beforeAll(async () => {
		report = await fullReport;
		primary = report.runs.find((run) => run.costPerSide === 0.002 && run.delayDays === 0);
	});

	it("are kept apart from the primary, at the deciding cost and without a delay", () => {
		expect(report.runs.map(({ variant }) => variant)).toEqual(Array(4).fill("primary"));
		expect(report.informationalRuns.map(({ variant }) => variant)).toEqual([
			"long-lookbacks",
			"fixed-universe",
			"no-order-minimum",
		]);
		for (const run of report.informationalRuns) {
			expect(run).toMatchObject({ costPerSide: 0.002, delayDays: 0 });
			expect(run.config).toEqual(primary?.config);
			expect(run.result).not.toEqual(primary?.result);
		}
	});

	it("each differ from the primary in one setting", () => {
		const settings = [primary, ...report.informationalRuns].map((run) => [
			run?.lookbacks,
			run?.fixedUniverse && run.fixedUniverse.toSorted(),
			run?.orderMinimum,
		]);
		const all = [5, 10, 20, 30, 60, 90, 150, 250, 360];
		const coins = ["BTC-USDT", "ETH-USDT", "GONE-USDT", "SOL-USDT", "THIN-USDT"];
		expect(settings).toEqual([
			[all, null, "5"],
			[[20, 30, 60, 90, 150, 250, 360], null, "5"],
			[all, coins, "5"],
			[all, null, "0"],
		]);
	});

	it("have no change that waits for a minimum when there is none", () => {
		const run = report.informationalRuns.find(({ variant }) => variant === "no-order-minimum");
		expect(primary?.result.changesDelayedByMinimum).toBeGreaterThan(0);
		expect(run?.result.changesDelayedByMinimum).toBe(0);
	});
});

describe("the baselines", () => {
	let report: Report;
	beforeAll(async () => {
		report = await fullReport;
	});

	it("are four, at the deciding cost and with the order minimum of the primary", () => {
		const coins = ["BTC-USDT", "ETH-USDT", "GONE-USDT", "SOL-USDT", "THIN-USDT"];
		expect(
			report.baselines.map(({ baseline, fixedUniverse }) => [baseline, fixedUniverse?.toSorted()]),
		).toEqual([
			["hold-bitcoin", ["BTC-USDT"]],
			["hold-basket", coins],
			["volatility-basket", undefined],
			["single-model", undefined],
		]);
		const primary = report.runs.find((run) => run.costPerSide === 0.002 && run.delayDays === 0);
		for (const { config, costPerSide, delayDays, orderMinimum } of report.baselines) {
			expect([costPerSide, delayDays, orderMinimum]).toEqual([0.002, 0, "5"]);
			expect(config.paper).toEqual(primary?.config.paper);
		}
	});

	it("have the same metrics as the primary, the recent period included", () => {
		for (const { result, recent } of report.baselines) {
			expect(result).toMatchObject({ firstDay: "2024-07-01", lastDay: "2025-06-30" });
			expect(Object.keys(result.byYear)).toEqual(["2024", "2025"]);
			expect(recent).toMatchObject({ firstDay: "2025-04-01", lastDay: "2025-06-30" });
		}
	});

	it("do not count as variants", () => {
		expect(report.variantsTried).toBe(3);
	});
});

describe("the comparison with random timing", () => {
	const { registration } = input;
	const fewDraws = {
		...input,
		registration: { ...registration, randomTiming: { ...registration.randomTiming, draws: 100 } },
	};

	it("is about the judged run, and states its gap to the engine", async () => {
		const { randomTiming, runs } = await createReport(fewDraws);
		const judged = runs.find((run) => run.costPerSide === 0.002 && run.delayDays === 0);
		expect(randomTiming?.draws).toBe(100);
		expect(randomTiming?.beaten).toBeGreaterThanOrEqual(0);
		expect(randomTiming?.beaten).toBeLessThanOrEqual(100);
		expect(randomTiming?.engineSharpe).toBe(judged?.result.sharpe);
		expect(randomTiming?.sharpeGap).toBeCloseTo(
			(randomTiming?.simplifiedSharpe ?? 0) - (judged?.result.sharpe ?? 0),
			12,
		);
		expect(randomTiming?.note).toContain("correlated");
		expect(randomTiming?.note).not.toContain("5%");
	});

	it("does not change the runs", async () => {
		const { runs } = await createReport(fewDraws);
		expect(runs).toEqual((await fullReport).runs);
	});

	it("is left out when the period has fewer possible shifts than registered draws", async () => {
		expect((await fullReport).randomTiming).toBeNull();
	});
});

describe("the luck in the result", () => {
	let report: Report;
	let judged: RunReport | undefined;
	beforeAll(async () => {
		report = await fullReport;
		judged = report.runs.find((run) => run.costPerSide === 0.002 && run.delayDays === 0);
	});

	it("is shown as intervals of the judged Sharpe ratio and its lead on the volatility basket", () => {
		const { bootstrap, baselines } = report;
		const other = baselines.find(({ baseline }) => baseline === "volatility-basket");
		expect(bootstrap).toMatchObject({ draws: 1000, blockDays: 20, confidence: 0.95 });
		expect(bootstrap.sharpe?.measured).toBe(judged?.result.sharpe);
		expect(bootstrap.sharpeDifference?.measured).toBe(
			(judged?.result.sharpe ?? 0) - (other?.result.sharpe ?? 0),
		);
		for (const interval of [bootstrap.sharpe, bootstrap.sharpeDifference]) {
			expect(interval?.low).toBeLessThan(interval?.high ?? Number.NaN);
		}
	});

	it("is shown as the Deflated Sharpe Ratio for 3, 10, 50 and 100 trials", () => {
		const { deflatedSharpe, informationalRuns } = report;
		expect(deflatedSharpe?.trials.map(({ count }) => count)).toEqual([3, 10, 50, 100]);
		expect(deflatedSharpe?.dayCount).toBe(365);
		expect((deflatedSharpe?.dailySharpe ?? 0) * Math.sqrt(365)).toBeCloseTo(
			judged?.result.sharpe ?? Number.NaN,
			12,
		);
		const [a = 0, b = 0, c = 0] = [judged, ...informationalRuns.slice(0, 2)].map(
			(run) => run?.result.sharpe ?? Number.NaN,
		);
		const variance = ((a - b) ** 2 + (a - c) ** 2 + (b - c) ** 2) / 6;
		expect(deflatedSharpe?.observedVariance).toBeCloseTo(variance / 365, 12);
	});
});

describe("two reports on the same input", () => {
	const short = { ...input, to: input.from + 40 * DAY_MS };

	it("are the same, and have no recent period when they end before it", async () => {
		const report = await createReport(short);
		expect(JSON.stringify(await createReport(short))).toBe(JSON.stringify(report));
		expect(report.runs.map(({ recent }) => recent)).toEqual([null, null, null, null]);
		expect(report.runs[0]?.result.tradeCount).toBeGreaterThan(0);
	});
});

describe("the verdict", () => {
	it("ends the report, from the judged run, the late run and the volatility-sized basket", async () => {
		const report = await fullReport;
		const { criteria, missingDelistedPairs, outcome } = report.verdict;
		const [, judged, , delayed] = report.runs;
		const basket = report.baselines.find(({ baseline }) => baseline === "volatility-basket");
		expect(Object.keys(report).at(-1)).toBe("verdict");
		expect(outcome).toBe("fail");
		expect(missingDelistedPairs).toHaveLength(13);
		expect(
			criteria.map(({ criterion, checks }) => [
				criterion,
				...checks.map(({ value, threshold }) => [value, threshold]),
			]),
		).toEqual([
			["drawdown", [judged?.result.maxDrawdown, 0.2]],
			["volatility-basket-sharpe", [judged?.result.sharpe, basket?.result.sharpe]],
			["random-timing", [null, 950]],
			[
				"recent-period",
				[judged?.recent?.netReturn, basket?.recent?.netReturn],
				[judged?.recent?.maxDrawdown, basket?.recent?.maxDrawdown],
			],
			[
				"profit",
				[expect.closeTo(Number(judged?.result.finalEquity) - 1000, 1), 0],
				expect.anything(),
			],
			[
				"delay",
				[judged?.result.sharpe, 0],
				[delayed?.result.sharpe, (judged?.result.sharpe ?? 0) / 2],
			],
		]);
	});
});

describe("a report on real data", () => {
	const text = JSON.parse(committed.registration);
	const registrationText = JSON.stringify({
		...text,
		period: { ...text.period, firstDay: "2024-07-01", lastDay: "2024-08-09" },
		criteria: {
			...text.criteria,
			recentPeriodFrom: { ...text.criteria.recentPeriodFrom, value: "2024-08-01" },
		},
		delistedPairs: parseRegistration(committed.registration).delistedPairs.map((pair) => ({
			...pair,
			lastTradingDay: "2024-07-15",
			tickerReusedOn: null,
		})),
	});
	const real = {
		...input,
		dataset: { ...input.dataset, kind: "archive" as const },
		datasetSha256: "ab".repeat(32),
		registration: parseRegistration(registrationText),
		committed: {
			...committed,
			registration: registrationText,
			datasetRecord: JSON.stringify({
				registration: "trend-basket",
				sha256: "ab".repeat(32),
				firstDay: "2024-07-01",
				lastDay: "2024-08-09",
			}),
		},
		to: input.from + 40 * DAY_MS,
	};

	it("runs when it matches the committed registration and dataset", async () => {
		const report = await createReport(real);
		expect(report).toMatchObject({ data: { kind: "archive" }, codeVersion: "def" });
	});

	it("is refused when it does not", async () => {
		await expect(createReport({ ...real, datasetSha256: "abc" })).rejects.toThrow("hash");
		const dirty = { ...real.committed, isDirty: true };
		await expect(createReport({ ...real, committed: dirty })).rejects.toThrow("uncommitted");
	});
});

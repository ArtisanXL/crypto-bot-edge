import { describe, expect, it } from "vite-plus/test";
import { createStrategy, parseTradingAccountConfig } from "../src/index.ts";

function parseMaxDrawdown(risk: { maxDrawdown?: string }): string {
	return parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "fixed-weight", interval: "1d", weights: { "BTC-USDT": 0.1 } },
		risk,
		execution: {},
		paper: { initialCash: "100", feeRate: "0", slippageRate: "0" },
	}).risk.maxDrawdown.toString();
}

describe("the drawdown limit of a trading account", () => {
	it("is 20% unless a lower one is set", () => {
		expect(parseMaxDrawdown({})).toBe("0.2");
		expect(parseMaxDrawdown({ maxDrawdown: "0.1" })).toBe("0.1");
	});

	it.each(["0.2001", "1", "0"])("cannot be %s", (maxDrawdown) => {
		expect(() => parseMaxDrawdown({ maxDrawdown })).toThrow("Expected a value");
	});
});

const parseRisk = (risk: { maxSpread?: string }) =>
	parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "fixed-weight", interval: "1d", weights: { "BTC-USDT": 0.1 } },
		risk,
		execution: {},
		paper: { initialCash: "100", feeRate: "0", slippageRate: "0" },
	}).risk;

describe("the maximum spread of a trading account", () => {
	it("is absent from the parsed configuration when it is not set", () => {
		expect(JSON.stringify(parseRisk({}))).toBe(
			'{"maxPositionWeight":"0.2","maxGrossExposure":"1","maxDailyLoss":"0.03","maxDrawdown":"0.2","maxQuoteAgeMs":30000,"maxUnpricedWeight":"0"}',
		);
		expect(parseRisk({ maxSpread: "0.02" }).maxSpread?.toString()).toBe("0.02");
	});

	it.each(["0", "1.01"])("cannot be %s", (maxSpread) => {
		expect(() => parseRisk({ maxSpread })).toThrow("Expected a value");
	});
});

const parseExecution = (execution: { earliestDecisionMs?: number }) =>
	parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "fixed-weight", interval: "1d", weights: { "BTC-USDT": 0.1 } },
		risk: {},
		execution,
		paper: { initialCash: "100", feeRate: "0", slippageRate: "0" },
	}).execution;

describe("the earliest decision time of a trading account", () => {
	it("is absent from the parsed configuration when it is not set", () => {
		expect(JSON.stringify(parseExecution({}))).toBe(
			'{"cashBuffer":"0.01","minTradeWeight":"0.01","driftBand":"0","planTtlMs":3600000,"missingCandleGraceMs":2100000,"unknownOrderGraceMs":120000}',
		);
		expect(parseExecution({ earliestDecisionMs: 300_000 }).earliestDecisionMs).toBe(300_000);
	});

	it.each([-1, 0.5, 2_100_001, 3_600_000])("cannot be %s", (earliestDecisionMs) => {
		expect(() => parseExecution({ earliestDecisionMs })).toThrow("earliestDecisionMs");
	});
});

const parseTrendBasket = (
	execution: { minTradeWeight?: string; driftBand?: string },
	risk: { maxUnpricedWeight?: string },
) =>
	parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "trend-basket" },
		risk,
		execution,
		paper: { initialCash: "1000", feeRate: "0.001", slippageRate: "0.001" },
	});

describe("a trend basket account", () => {
	const execution = { minTradeWeight: "0", driftBand: "0.2" };
	const risk = { maxUnpricedWeight: "0.2" };

	it("creates the strategy", () => {
		const strategy = createStrategy(parseTrendBasket(execution, risk).strategy);
		expect(strategy.id).toBe("trend-basket");
		expect(strategy.universe.kind).toBe("monthly");
	});

	it.each([
		["minTradeWeight", { driftBand: "0.2" }, risk],
		["minTradeWeight", { ...execution, minTradeWeight: "0.001" }, risk],
		["driftBand", { minTradeWeight: "0" }, risk],
		["driftBand", { ...execution, driftBand: "0.1" }, risk],
		["maxUnpricedWeight", execution, {}],
		["maxUnpricedWeight", execution, { maxUnpricedWeight: "0.3" }],
	])("is refused with another %s", (name, otherExecution, otherRisk) => {
		expect(() => parseTrendBasket(otherExecution, otherRisk)).toThrow(name);
	});
});

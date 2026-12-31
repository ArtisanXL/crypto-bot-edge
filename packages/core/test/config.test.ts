import { describe, expect, it } from "vite-plus/test";
import { parseTradingAccountConfig } from "../src/index.ts";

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

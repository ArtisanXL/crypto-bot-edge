import type { Clock } from "@crypto-bot-edge/core";
import { DAY_MS, parseTradingAccountConfig } from "@crypto-bot-edge/core";
import { SYNTHETIC_INSTRUMENTS, SyntheticMarketData } from "@crypto-bot-edge/exchanges";
import { expect, it } from "vite-plus/test";
import { runBacktest, runBuyAndHold } from "../src/backtest.ts";

const from = Date.UTC(2025, 0, 1);

function options(feeRate: string) {
	return {
		config: parseTradingAccountConfig({
			id: "test",
			mode: "paper",
			strategy: {
				kind: "fixed-weight",
				interval: "1d",
				weights: { "BTC-USDT": 0.15, "ETH-USDT": 0.15 },
			},
			risk: {},
			execution: {},
			paper: { initialCash: "10000", feeRate, slippageRate: "0.0005" },
		}),
		createMarketData: (clock: Clock) =>
			new SyntheticMarketData({
				instruments: SYNTHETIC_INSTRUMENTS,
				seed: 7,
				spreadRate: 0.0002,
				clock,
			}),
		from,
		to: from + 30 * DAY_MS,
	};
}

it("gives the same result for the same inputs", async () => {
	const first = await runBacktest(options("0.001"));
	expect(await runBacktest(options("0.001"))).toEqual(first);
	expect(first.tradeCount).toBeGreaterThan(0);
	expect(first.averageExposure).toBeCloseTo(0.3, 1);
});

it("returns less when fees are higher", async () => {
	const cheap = await runBacktest(options("0"));
	const expensive = await runBacktest(options("0.01"));
	expect(expensive.netReturn).toBeLessThan(cheap.netReturn);
});

it("buys the benchmark once", async () => {
	const benchmark = await runBuyAndHold(options("0.001"));
	expect(benchmark.tradeCount).toBe(2);
	expect(benchmark.averageExposure).toBeGreaterThan(0.95);
});

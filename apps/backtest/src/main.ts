import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import type { Clock } from "@crypto-bot-edge/core";
import { DAY_MS, parseTradingAccountConfig } from "@crypto-bot-edge/core";
import { SYNTHETIC_INSTRUMENTS, SyntheticMarketData } from "@crypto-bot-edge/exchanges";
import { runBacktest, runBuyAndHold } from "./backtest.ts";

const { values } = parseArgs({
	options: {
		from: { type: "string", default: "2025-01-01" },
		days: { type: "string", default: "365" },
		seed: { type: "string", default: "1" },
	},
});

function git(...args: Array<string>): string {
	return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const from = Date.parse(`${values.from}T00:00:00Z`);
const days = Number(values.days);
const seed = Number(values.seed);
if (!Number.isFinite(from) || !Number.isInteger(days) || !Number.isInteger(seed)) {
	throw new TypeError("Usage: pnpm backtest [--from YYYY-MM-DD] [--days N] [--seed N]");
}

const configInput = {
	id: "backtest",
	mode: "paper" as const,
	strategy: {
		kind: "fixed-weight" as const,
		interval: "1d" as const,
		weights: { "BTC-USDT": 0.15, "ETH-USDT": 0.15, "SOL-USDT": 0.15 },
	},
	risk: {},
	execution: {},
	paper: { initialCash: "10000", feeRate: "0.001", slippageRate: "0.0005" },
};
const spreadRate = 0.0002;
const options = {
	config: parseTradingAccountConfig(configInput),
	createMarketData: (clock: Clock) =>
		new SyntheticMarketData({ instruments: SYNTHETIC_INSTRUMENTS, seed, spreadRate, clock }),
	from,
	to: from + days * DAY_MS,
};

const report = {
	warning: "Synthetic prices. These results say nothing about real markets.",
	codeVersion: git("rev-parse", "HEAD") + (git("status", "--porcelain") ? "-dirty" : ""),
	period: { from: new Date(options.from).toISOString(), to: new Date(options.to).toISOString() },
	seed,
	spreadRate,
	config: options.config,
	variantsTried: 1,
	strategy: await runBacktest(options),
	buyAndHold: await runBuyAndHold(options),
};
console.log(JSON.stringify(report, null, 2));

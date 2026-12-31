import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DAY_MS, parseTradingAccountConfig } from "@crypto-bot-edge/core";
import { runBacktest, runBuyAndHold } from "./backtest.ts";
import { datasetSchema } from "./dataset.ts";

const { values } = parseArgs({
	options: {
		data: {
			type: "string",
			default: fileURLToPath(new URL("../fixtures/made-up-prices.json", import.meta.url)),
		},
		from: { type: "string", default: "2025-01-02" },
		days: { type: "string", default: "39" },
	},
});

function git(...args: Array<string>): string {
	return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const from = Date.parse(`${values.from}T00:00:00Z`);
const days = Number(values.days);
if (!Number.isFinite(from) || !Number.isInteger(days)) {
	throw new TypeError("Usage: pnpm backtest [--data FILE] [--from YYYY-MM-DD] [--days N]");
}

const file = readFileSync(values.data);
const dataset = datasetSchema.parse(JSON.parse(file.toString("utf8")));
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
	paper: { initialCash: "10000", feeRate: "0.001", slippageRate: "0.001" },
};
const options = {
	config: parseTradingAccountConfig(configInput),
	dataset,
	orderMinimum: "5",
	from,
	to: from + days * DAY_MS,
};

const report = {
	data: {
		kind: dataset.kind,
		source: dataset.source,
		sha256: createHash("sha256").update(file).digest("hex"),
	},
	codeVersion: git("rev-parse", "HEAD") + (git("status", "--porcelain") ? "-dirty" : ""),
	period: { from: new Date(options.from).toISOString(), to: new Date(options.to).toISOString() },
	orderMinimum: options.orderMinimum,
	config: options.config,
	variantsTried: 1,
	strategy: await runBacktest(options),
	buyAndHold: await runBuyAndHold(options),
};
console.log(JSON.stringify(report, null, 2));

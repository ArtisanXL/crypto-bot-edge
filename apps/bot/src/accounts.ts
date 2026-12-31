import type { TradingAccountConfig } from "@crypto-bot-edge/core";
import { parseTradingAccountConfig } from "@crypto-bot-edge/core";

const configs = [
	parseTradingAccountConfig({
		id: "paper-demo",
		mode: "paper",
		strategy: {
			kind: "fixed-weight",
			interval: "1d",
			weights: { "BTC-USDT": 0.15, "ETH-USDT": 0.15, "SOL-USDT": 0.15 },
		},
		risk: {},
		execution: {},
		paper: { initialCash: "10000", feeRate: "0.001", slippageRate: "0.0005" },
	}),
];

export const TRADING_ACCOUNTS: ReadonlyMap<string, TradingAccountConfig> = new Map(
	configs.map((config) => [config.id, config]),
);

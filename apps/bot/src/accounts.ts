import type { TradingAccountConfig } from "@crypto-bot-edge/core";
import { parseTradingAccountConfig } from "@crypto-bot-edge/core";

export interface BotAccount {
	config: TradingAccountConfig;
	/** `synthetic` prices are made up and need no request. */
	marketData: "synthetic" | "okx";
	/**
	 * True without a start day: the account reads prices and measures how well that works, but makes
	 * no decision and sends no order.
	 */
	isWaiting: boolean;
}

const accounts: ReadonlyArray<BotAccount> = [
	{
		config: parseTradingAccountConfig({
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
		marketData: "synthetic",
		isWaiting: false,
	},
	{
		config: parseTradingAccountConfig({
			id: "paper-trend-basket",
			mode: "paper",
			strategy: { kind: "trend-basket" },
			risk: { maxUnpricedWeight: "0.2", maxSpread: "0.02" },
			execution: { minTradeWeight: "0", driftBand: "0.2", earliestDecisionMs: 300_000 },
			paper: { initialCash: "1000", feeRate: "0.001", slippageRate: "0.0005" },
		}),
		marketData: "okx",
		isWaiting: true,
	},
];

export const TRADING_ACCOUNTS: ReadonlyMap<string, BotAccount> = new Map(
	accounts.map((account) => [account.config.id, account]),
);

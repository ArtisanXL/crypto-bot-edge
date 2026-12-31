import { z } from "zod";
import { Decimal } from "./decimal.ts";
import { createFixedWeightStrategy } from "./strategies/fixed-weight.ts";
import { createTrendBasketStrategy } from "./strategies/trend-basket.ts";
import type { Strategy } from "./strategy.ts";

/** A decimal string between two bounds, both inclusive. */
function decimalBetween(min: number, max: number) {
	return z
		.string()
		.regex(/^\d+(\.\d+)?$/u, "Expected a plain decimal string")
		.transform((value) => new Decimal(value))
		.refine((value) => value.gte(min) && value.lte(max), `Expected a value from ${min} to ${max}`);
}

const fixedWeightSchema = z.strictObject({
	kind: z.literal("fixed-weight"),
	interval: z.enum(["1h", "4h", "1d"]),
	weights: z
		.record(z.string().min(1), z.number().min(-1).max(1))
		.refine((weights) => Object.keys(weights).length > 0, "Expected at least one instrument"),
});

/** Defaults follow Zarattini, Pagani and Barbon (2025), except for `maxScale`, which they set to 2. */
const trendBasketSchema = z.strictObject({
	kind: z.literal("trend-basket"),
	instruments: z
		.array(z.string().min(1))
		.min(1)
		.refine((ids) => new Set(ids).size === ids.length, "Expected unique instruments"),
	lookbacks: z
		.array(z.int().min(2).max(1000))
		.min(1)
		.default([5, 10, 20, 30, 60, 90, 150, 250, 360]),
	volatilityWindow: z.int().min(2).max(1000).default(90),
	targetVolatility: z.number().positive().max(2).default(0.25),
	maxScale: z.number().positive().max(1).default(1),
	resizeThreshold: z.number().min(0).max(1).default(0.2),
});

/** `mode` accepts only `paper`: live trading does not exist yet and cannot be configured. */
export const tradingAccountConfigSchema = z.strictObject({
	id: z.string().regex(/^[a-z0-9-]{1,40}$/u),
	mode: z.literal("paper"),
	strategy: z.discriminatedUnion("kind", [fixedWeightSchema, trendBasketSchema]),
	risk: z.strictObject({
		maxPositionWeight: decimalBetween(0, 1).prefault("0.2"),
		maxGrossExposure: decimalBetween(0, 1).prefault("1"),
		maxDailyLoss: decimalBetween(0.0001, 1).prefault("0.03"),
		maxQuoteAgeMs: z.int().positive().default(30_000),
	}),
	execution: z.strictObject({
		cashBuffer: decimalBetween(0, 0.5).prefault("0.01"),
		minTradeWeight: decimalBetween(0, 0.5).prefault("0.01"),
		/** How long planned orders of a rebalance may wait for submission. */
		planTtlMs: z.int().positive().default(3_600_000),
		/** How long an order the exchange does not know stays unresolved. */
		unknownOrderGraceMs: z.int().positive().default(120_000),
	}),
	paper: z.strictObject({
		initialCash: decimalBetween(0, 1e12),
		feeRate: decimalBetween(0, 0.1),
		slippageRate: decimalBetween(0, 0.1),
	}),
});

export type TradingAccountConfig = z.output<typeof tradingAccountConfigSchema>;
export type TradingAccountConfigInput = z.input<typeof tradingAccountConfigSchema>;

export function parseTradingAccountConfig(input: TradingAccountConfigInput): TradingAccountConfig {
	return tradingAccountConfigSchema.parse(input);
}

export function createStrategy(config: TradingAccountConfig["strategy"]): Strategy {
	switch (config.kind) {
		case "fixed-weight":
			return createFixedWeightStrategy(config);
		case "trend-basket":
			return createTrendBasketStrategy(config);
	}
}

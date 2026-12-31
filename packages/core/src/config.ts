import { z } from "zod";
import { Decimal } from "./decimal.ts";
import { createFixedWeightStrategy } from "./strategies/fixed-weight.ts";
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

/** `mode` accepts only `paper`: live trading does not exist yet and cannot be configured. */
export const tradingAccountConfigSchema = z.strictObject({
	id: z.string().regex(/^[a-z0-9-]{1,40}$/u),
	mode: z.literal("paper"),
	strategy: z.discriminatedUnion("kind", [fixedWeightSchema]),
	risk: z.strictObject({
		maxPositionWeight: decimalBetween(0, 1).prefault("0.2"),
		maxGrossExposure: decimalBetween(0, 1).prefault("1"),
		maxDailyLoss: decimalBetween(0.0001, 1).prefault("0.03"),
		/** Capped at 20%, the largest loss the owner accepts. */
		maxDrawdown: decimalBetween(0.0001, 0.2).prefault("0.2"),
		maxQuoteAgeMs: z.int().positive().default(30_000),
		maxUnpricedWeight: decimalBetween(0, 1).prefault("0"),
	}),
	execution: z.strictObject({
		cashBuffer: decimalBetween(0, 0.5).prefault("0.01"),
		minTradeWeight: decimalBetween(0, 0.5).prefault("0.01"),
		/** Largest drift from the target, as a fraction of the target, that is not traded. */
		driftBand: decimalBetween(0, 0.5).prefault("0"),
		/** How long planned orders of a rebalance may wait for submission. */
		planTtlMs: z.int().positive().default(3_600_000),
		/** How long a decision waits for missing candles, counted from the close of the candle. */
		missingCandleGraceMs: z.int().min(0).default(2_100_000),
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
	return createFixedWeightStrategy(config);
}

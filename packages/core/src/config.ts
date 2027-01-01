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

/** Its rules are fixed in the strategy, so there is nothing to choose. */
const trendBasketSchema = z.strictObject({ kind: z.literal("trend-basket") });

/**
 * One trend model is worth less than 1% of equity, so any smallest trade weight would drop its
 * signals. The band and the unpriced weight are the values that the strategy was specified with.
 */
const TREND_BASKET_REQUIREMENTS = [
	{ section: "execution", setting: "minTradeWeight", required: 0 },
	{ section: "execution", setting: "driftBand", required: 0.2 },
	{ section: "risk", setting: "maxUnpricedWeight", required: 0.2 },
] as const;

/** `mode` accepts only `paper`: live trading does not exist yet and cannot be configured. */
export const tradingAccountConfigSchema = z
	.strictObject({
		id: z.string().regex(/^[a-z0-9-]{1,40}$/u),
		mode: z.literal("paper"),
		strategy: z.discriminatedUnion("kind", [fixedWeightSchema, trendBasketSchema]),
		risk: z.strictObject({
			maxPositionWeight: decimalBetween(0, 1).prefault("0.2"),
			maxGrossExposure: decimalBetween(0, 1).prefault("1"),
			maxDailyLoss: decimalBetween(0.0001, 1).prefault("0.03"),
			/** Capped at 20%, the largest loss the owner accepts. */
			maxDrawdown: decimalBetween(0.0001, 0.2).prefault("0.2"),
			maxQuoteAgeMs: z.int().positive().default(30_000),
			maxUnpricedWeight: decimalBetween(0, 1).prefault("0"),
			/** Left out means no limit. */
			maxSpread: decimalBetween(0.0001, 1).optional(),
		}),
		execution: z
			.strictObject({
				cashBuffer: decimalBetween(0, 0.5).prefault("0.01"),
				minTradeWeight: decimalBetween(0, 0.5).prefault("0.01"),
				/** Largest drift from the target, as a fraction of the target, that is not traded. */
				driftBand: decimalBetween(0, 0.5).prefault("0"),
				/** How long planned orders of a rebalance may wait for submission. */
				planTtlMs: z.int().positive().default(3_600_000),
				/**
				 * How long a decision waits for missing candles, fresh quotes and a reselection, counted
				 * from the close of the candle.
				 */
				missingCandleGraceMs: z.int().min(0).default(2_100_000),
				/**
				 * Time after the close of a candle before which it is not decided. Left out means 0. At most
				 * `missingCandleGraceMs`, and less than the shortest strategy interval, because a later close
				 * would always come first.
				 */
				earliestDecisionMs: z.int().min(0).lt(3_600_000).optional(),
				/** How long an order the exchange does not know stays unresolved. */
				unknownOrderGraceMs: z.int().positive().default(120_000),
			})
			.refine(
				({ earliestDecisionMs = 0, missingCandleGraceMs }) =>
					earliestDecisionMs <= missingCandleGraceMs,
				{ path: ["earliestDecisionMs"], message: "Expected at most missingCandleGraceMs" },
			),
		paper: z.strictObject({
			initialCash: decimalBetween(0, 1e12),
			feeRate: decimalBetween(0, 0.1),
			slippageRate: decimalBetween(0, 0.1),
		}),
	})
	.superRefine((config, context) => {
		if (config.strategy.kind !== "trend-basket") {
			return;
		}
		const actual = { ...config.execution, ...config.risk };
		for (const { section, setting, required } of TREND_BASKET_REQUIREMENTS) {
			if (!actual[setting].eq(required)) {
				context.addIssue({
					code: "custom",
					path: [section, setting],
					message: `A trend basket account needs ${required}`,
				});
			}
		}
	});

export type TradingAccountConfig = z.output<typeof tradingAccountConfigSchema>;
export type TradingAccountConfigInput = z.input<typeof tradingAccountConfigSchema>;

export function parseTradingAccountConfig(input: TradingAccountConfigInput): TradingAccountConfig {
	return tradingAccountConfigSchema.parse(input);
}

export function createStrategy(config: TradingAccountConfig["strategy"]): Strategy {
	return config.kind === "trend-basket"
		? createTrendBasketStrategy()
		: createFixedWeightStrategy(config);
}

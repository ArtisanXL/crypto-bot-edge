import { z } from "zod";

const reason = z.string().min(1);
const day = z.iso.date();
const fraction = z.number().gt(0).lt(1);
const usdt = z.string().regex(/^\d+(\.\d+)?$/u, "Expected a plain decimal string");
const count = z.int().positive();

function registered<T extends z.ZodType>(value: T) {
	return z.strictObject({ value, reason });
}

const delistedPairSchema = z.strictObject({
	symbol: z.string().regex(/^[A-Z0-9]+USDT$/u),
	/** UTC day of the last daily candle that contains trades. */
	lastTradingDay: day,
	announcement: z.url({ protocol: /^https$/u, hostname: /^www\.binance\.com$/u }),
	/** UTC day on which the same symbol started trading a different asset, or null. */
	tickerReusedOn: day.nullable(),
});

/**
 * Everything about a backtest that must be fixed before its first run on real data.
 * Rates and shares are fractions. Amounts are decimal strings in USDT. Days are in UTC.
 */
export const registrationSchema = z
	.strictObject({
		id: z.string().min(1),
		registeredOn: day,
		changePolicy: z.string().min(1),
		spec: z.url(),
		/** Both days are included. */
		period: z.strictObject({ firstDay: day, lastDay: day, reason }),
		initialCash: registered(usdt),
		costPerSide: z.strictObject({
			deciding: fraction,
			informational: z.array(fraction).min(1),
			fee: fraction,
			reason,
		}),
		orderMinimum: registered(usdt),
		seed: registered(z.int().min(0)),
		randomTiming: z.strictObject({ draws: count, minShiftDays: count, reason }),
		bootstrap: z.strictObject({ draws: count, blockDays: count, confidence: fraction, reason }),
		deflatedSharpe: z.strictObject({
			trialCounts: z.array(z.int().min(2)).min(1),
			varianceRule: z.literal("max(observed-across-variants, 1/(T-1))"),
			reason,
		}),
		criteria: z.strictObject({
			maxDrawdown: registered(fraction),
			minBeatenDraws: registered(count),
			recentPeriodFrom: registered(day),
			maxInstrumentProfitShare: registered(fraction),
			minDelayedSharpeShare: registered(fraction),
			minSharpe: registered(z.number()),
			minNetProfit: registered(usdt),
		}),
		delistedPairs: z.array(delistedPairSchema).min(10),
	})
	.refine(({ period }) => period.firstDay < period.lastDay, "The period ends before it starts")
	.refine(
		({ period, criteria }) =>
			criteria.recentPeriodFrom.value > period.firstDay &&
			criteria.recentPeriodFrom.value < period.lastDay,
		"The recent period must start inside the period",
	)
	.refine(
		({ criteria, randomTiming }) => criteria.minBeatenDraws.value <= randomTiming.draws,
		"More draws must be beaten than are drawn",
	)
	.refine(
		({ costPerSide }) =>
			[costPerSide.deciding, ...costPerSide.informational].every((cost) => cost >= costPerSide.fee),
		"A cost per side cannot be below the fee",
	)
	.refine(
		({ delistedPairs }) =>
			new Set(delistedPairs.map((pair) => pair.symbol)).size === delistedPairs.length,
		"A delisted pair is listed twice",
	)
	.refine(
		({ delistedPairs, period }) =>
			delistedPairs.every(
				(pair) =>
					pair.lastTradingDay >= period.firstDay &&
					pair.lastTradingDay < period.lastDay &&
					(pair.tickerReusedOn === null || pair.tickerReusedOn > pair.lastTradingDay),
			),
		"A delisted pair has impossible dates",
	);

export type Registration = z.output<typeof registrationSchema>;

/** Throws when the text is not a complete, valid registration. */
export function parseRegistration(text: string): Registration {
	return registrationSchema.parse(JSON.parse(text));
}

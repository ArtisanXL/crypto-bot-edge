import { z } from "zod";
import type { Candle } from "../market.ts";
import type { JsonValue, Strategy } from "../strategy.ts";

export interface TrendBasketParams {
	instruments: ReadonlyArray<string>;
	/** Channel lengths in days. Each one is a separate model with an equal share of the coin. */
	lookbacks: ReadonlyArray<number>;
	/** Daily returns used for the volatility estimate. */
	volatilityWindow: number;
	/** Annualized volatility each coin is sized to, as a fraction. */
	targetVolatility: number;
	/** Largest volatility multiplier. 1 means no leverage. */
	maxScale: number;
	/** Relative change in the volatility multiplier that is needed before resizing. */
	resizeThreshold: number;
}

const instrumentStateSchema = z.object({
	lastOpenTime: z.number(),
	/** Trailing stop per lookback, or null while that model holds no position. */
	stops: z.array(z.number().nullable()),
	scale: z.number().nullable(),
});
const stateSchema = z.record(z.string(), instrumentStateSchema);
type InstrumentState = z.output<typeof instrumentStateSchema>;

/**
 * Volatility of the last `window` daily returns, annualized over 365 days, as a fraction.
 * Uses the sample standard deviation.
 */
export function annualizedVolatility(closes: ReadonlyArray<number>, window: number): number {
	const recent = closes.slice(-(window + 1));
	if (recent.length < window + 1) {
		throw new Error(`Volatility needs ${window + 1} closes`);
	}
	const returns = recent.slice(1).map((close, index) => close / (recent[index] ?? Number.NaN) - 1);
	const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
	const variance =
		returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
	return Math.sqrt(variance * 365);
}

/**
 * Advances one channel model by one closed candle and returns its new trailing stop.
 * `window` holds the last `lookback` closes, including the newest. A flat model enters when the
 * newest close is above all earlier ones, so an unchanged price never triggers an entry.
 */
export function nextTrailingStop(
	window: ReadonlyArray<number>,
	stop: number | null,
): number | null {
	const close = window.at(-1);
	if (close === undefined) {
		throw new Error("A channel needs at least one close");
	}
	const midpoint = (Math.max(...window) + Math.min(...window)) / 2;
	if (stop === null) {
		return close > Math.max(...window.slice(0, -1)) ? midpoint : null;
	}
	return close < stop ? null : Math.max(stop, midpoint);
}

/**
 * Long-only Donchian ensemble over a basket of coins, after Zarattini, Pagani and Barbon (2025).
 * Weight per coin = 1 / coins * (long models / models) * min(target / volatility, maxScale).
 *
 * Stops are rebuilt from candles when there is no usable state, and missed candles are replayed.
 * After a gap of `d` days, the longest channels replay on windows that are up to `d` days short.
 */
export function createTrendBasketStrategy(params: TrendBasketParams): Strategy {
	const { instruments, lookbacks, volatilityWindow, targetVolatility, maxScale } = params;

	const advance = (candles: ReadonlyArray<Candle>, previous: InstrumentState | undefined) => {
		const closes = candles.map((candle) => candle.close);
		const lastIndex = candles.findIndex((candle) => candle.openTime === previous?.lastOpenTime);
		const isUsable = lastIndex !== -1 && previous?.stops.length === lookbacks.length;
		const stops = lookbacks.map((lookback, model) => {
			let stop = isUsable ? (previous.stops[model] ?? null) : null;
			for (let index = isUsable ? lastIndex + 1 : 0; index < closes.length; index++) {
				if (isUsable || index + 1 >= lookback) {
					stop = nextTrailingStop(closes.slice(Math.max(0, index + 1 - lookback), index + 1), stop);
				}
			}
			return stop;
		});

		const longCount = stops.filter((stop) => stop !== null).length;
		let scale: number | null = null;
		if (longCount > 0) {
			const desired = Math.min(
				targetVolatility / annualizedVolatility(closes, volatilityWindow),
				maxScale,
			);
			const held = isUsable ? previous.scale : null;
			const isClose = held !== null && Math.abs(desired / held - 1) <= params.resizeThreshold;
			scale = isClose ? held : desired;
		}
		return {
			state: { lastOpenTime: candles.at(-1)?.openTime ?? 0, stops, scale },
			weight: ((scale ?? 0) * longCount) / lookbacks.length / instruments.length,
		};
	};

	return {
		id: "trend-basket",
		version: "1",
		interval: "1d",
		universe: instruments,
		lookback: Math.max(...lookbacks, volatilityWindow + 1),
		decide: ({ candles, state }) => {
			const previous = stateSchema.safeParse(state).data ?? {};
			const nextState: Record<string, JsonValue> = {};
			const targets = new Map<string, number>();
			for (const id of instruments) {
				const result = advance(candles.get(id) ?? [], previous[id]);
				nextState[id] = result.state;
				targets.set(id, result.weight);
			}
			return { targets, state: nextState };
		},
	};
}

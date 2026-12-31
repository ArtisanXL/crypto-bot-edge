import { z } from "zod";
import type { Candle } from "../market.ts";
import type { Strategy } from "../strategy.ts";
import { DAY_MS } from "../time.ts";
import { TREND_BASKET_UNIVERSE_RULE } from "../universe.ts";

/** Window of each trend model, in available daily closes, the newest included. */
const LOOKBACKS = [5, 10, 20, 30, 60, 90, 150, 250, 360];
const LONGEST_LOOKBACK = Math.max(...LOOKBACKS);
/** Annualized volatility up to which a coin gets its full share. */
const VOLATILITY_TARGET = 0.25;
/** Number of daily returns that the volatility covers. */
const VOLATILITY_DAYS = 90;
/** Largest number of missing days in a row that a history may bridge. */
const MAX_MISSING_DAYS = 7;
/** Divisor of every weight, also when fewer coins are held. */
const BASKET_SIZE = TREND_BASKET_UNIVERSE_RULE.size;

const instrumentStateSchema = z.strictObject({
	/** Open time of the newest candle that the stops include, UTC epoch ms. */
	lastOpenTime: z.int(),
	/** Trailing stop of each trend model in the order of the lookbacks, or null while it is flat. */
	stops: z.array(z.number().nullable()).length(LOOKBACKS.length),
});
const stateSchema = z.record(z.string(), instrumentStateSchema);

type InstrumentState = z.output<typeof instrumentStateSchema>;

/** Drops everything before the newest gap that is too long to bridge. */
function connectedCandles(candles: ReadonlyArray<Candle>): ReadonlyArray<Candle> {
	const start = candles.findLastIndex(({ openTime }, index) => {
		const previous = candles[index - 1];
		return previous && openTime - previous.openTime > (MAX_MISSING_DAYS + 1) * DAY_MS;
	});
	return candles.slice(Math.max(start, 0));
}

/**
 * Trailing stop after the newest close of a full window, or null when the model is then flat.
 * `stop` is the one after the close before.
 */
function nextStop(stop: number | null, window: ReadonlyArray<number>): number | null {
	const close = window.at(-1) ?? 0;
	const midpoint = (Math.max(...window) + Math.min(...window)) / 2;
	if (stop === null) {
		return close > Math.max(...window.slice(0, -1)) ? midpoint : null;
	}
	return close < stop ? null : Math.max(stop, midpoint);
}

/** Applies every candle that `previous` does not include yet. Needs at least one candle. */
function replay(
	candles: ReadonlyArray<Candle>,
	previous: InstrumentState | undefined,
): InstrumentState {
	const closes = candles.map(({ close }) => close);
	let { lastOpenTime, stops } = previous ?? {
		lastOpenTime: -Infinity,
		stops: LOOKBACKS.map(() => null),
	};
	for (const [index, { openTime }] of candles.entries()) {
		if (openTime > lastOpenTime) {
			const end = index + 1;
			stops = LOOKBACKS.map((lookback, model) => {
				const stop = stops[model] ?? null;
				return end < lookback ? stop : nextStop(stop, closes.slice(end - lookback, end));
			});
			lastOpenTime = openTime;
		}
	}
	return { lastOpenTime, stops };
}

/**
 * Sample standard deviation of the newest daily returns times `sqrt(365)`, as a fraction. Null
 * while there are too few closes.
 */
function annualizedVolatility(candles: ReadonlyArray<Candle>): number | null {
	const closes = candles.slice(-VOLATILITY_DAYS - 1).map(({ close }) => close);
	if (closes.length <= VOLATILITY_DAYS) {
		return null;
	}
	const returns = closes.slice(1).map((close, index) => close / (closes[index] ?? 0) - 1);
	const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
	const squares = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0);
	return Math.sqrt((squares / (returns.length - 1)) * 365);
}

function countLongModels({ stops }: InstrumentState): number {
	return stops.filter((stop) => stop !== null).length;
}

/**
 * Holds each coin of a monthly universe while its trend models are long. A model enters when a
 * close is above every earlier close in its window, and exits when a close is below its trailing
 * stop of the day before. The stop follows the midpoint of the highest and lowest close upwards.
 *
 * The weight of a coin is
 * `(1 / 12) * (long models / 9) * min(0.25 / volatility, 1)`, however many coins are held.
 * A coin has no weight while it has too few closes for a volatility.
 */
export function createTrendBasketStrategy(): Strategy {
	return {
		id: "trend-basket",
		version: "1",
		parameters: {
			basketSize: BASKET_SIZE,
			lookbacks: LOOKBACKS,
			maxMissingDays: MAX_MISSING_DAYS,
			volatilityDays: VOLATILITY_DAYS,
			volatilityTarget: VOLATILITY_TARGET,
		},
		interval: "1d",
		universe: { kind: "monthly", rule: TREND_BASKET_UNIVERSE_RULE },
		history: { withState: LONGEST_LOOKBACK, withoutState: 2 * LONGEST_LOOKBACK },
		decide: ({ universe, candles, state }) => {
			const previousStates = new Map(Object.entries(stateSchema.parse(state ?? {})));
			const states = new Map<string, InstrumentState>();
			const targets = new Map<string, number>();
			const longModelCounts = new Map<string, number>();
			for (const instrumentId of universe) {
				const previous = previousStates.get(instrumentId);
				const connected = connectedCandles(candles.get(instrumentId) ?? []);
				const [first] = connected;
				const isStateConnected =
					first === undefined || (previous && previous.lastOpenTime >= first.openTime);
				const usable = isStateConnected ? previous : undefined;
				const current = first ? replay(connected, usable) : usable;
				const longModels = current ? countLongModels(current) : 0;
				longModelCounts.set(instrumentId, longModels);
				if (current) {
					states.set(instrumentId, current);
				}
				const volatility = annualizedVolatility(connected);
				if (longModels > 0 && volatility !== null) {
					const share = longModels / LOOKBACKS.length / BASKET_SIZE;
					targets.set(instrumentId, share * Math.min(VOLATILITY_TARGET / volatility, 1));
				}
			}
			return { targets, longModelCounts, state: Object.fromEntries(states) };
		},
	};
}

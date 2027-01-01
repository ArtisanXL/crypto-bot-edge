export type CandleInterval = "5m" | "1h" | "4h" | "1d";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

const INTERVAL_MS: Record<CandleInterval, number> = {
	"5m": 5 * MINUTE_MS,
	"1h": HOUR_MS,
	"4h": 4 * HOUR_MS,
	"1d": DAY_MS,
};

export interface Clock {
	/** Current time in UTC epoch milliseconds. */
	now(): number;
}

export function intervalMs(interval: CandleInterval): number {
	return INTERVAL_MS[interval];
}

/**
 * Open time (UTC epoch ms) of the newest candle that is closed at `now`.
 * A candle covers `[openTime, openTime + interval)`, aligned to the Unix epoch.
 */
export function lastClosedOpenTime(now: number, interval: CandleInterval): number {
	const length = intervalMs(interval);
	return Math.floor(now / length) * length - length;
}

/** Start of the UTC month that contains `time`. Both are epoch ms. */
export function utcMonthStart(time: number): number {
	const date = new Date(time);
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/** UTC calendar day as `YYYY-MM-DD`. */
export function utcDay(now: number): string {
	return new Date(now).toISOString().slice(0, 10);
}

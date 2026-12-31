import { sharpeRatio } from "./metrics.ts";
import { createRandom } from "./random.ts";
import type { Registration } from "./registration.ts";

export type BootstrapSettings = Pick<
	Registration["bootstrap"],
	"draws" | "blockDays" | "confidence"
>;

export interface Interval {
	/** Of the days as they happened. */
	measured: number;
	low: number;
	high: number;
}

/**
 * Intervals of annualized Sharpe ratios. An interval is null when a ratio is undefined for the
 * measured days or for any draw, or when the period is not longer than one block.
 */
export interface BootstrapIntervals extends BootstrapSettings {
	sharpe: Interval | null;
	/** Sharpe ratio of the strategy minus that of the baseline, both on the same drawn days. */
	sharpeDifference: Interval | null;
}

/**
 * Draws as many days as the period has, as indexes from 0, in blocks of consecutive days that start
 * anywhere with the same chance. A block that reaches the end of the period continues at its first
 * day, so every day is equally likely. The last block is cut to fit.
 */
export function drawBlocks(
	dayCount: number,
	blockDays: number,
	random: () => number,
): Array<number> {
	let start = 0;
	return Array.from({ length: dayCount }, (_, index) => {
		const offset = index % blockDays;
		if (offset === 0) {
			start = Math.floor(random() * dayCount);
		}
		return (start + offset) % dayCount;
	});
}

function sharpeOn(returns: ReadonlyArray<number>, days: ReadonlyArray<number>): number | null {
	return sharpeRatio(days.map((day) => returns[day] ?? Number.NaN));
}

/** Value at a share from 0 to 1 of the sorted values, interpolated between neighbors. */
function quantile(sorted: ReadonlyArray<number>, share: number): number {
	const position = share * (sorted.length - 1);
	const index = Math.floor(position);
	const lower = sorted[index] ?? Number.NaN;
	const upper = sorted[index + 1] ?? lower;
	return lower + (upper - lower) * (position - index);
}

function toInterval(
	measured: number | null,
	draws: ReadonlyArray<number | null>,
	confidence: number,
): Interval | null {
	const sorted = draws.filter((value) => value !== null).toSorted((a, b) => a - b);
	if (measured === null || sorted.length < draws.length) {
		return null;
	}
	const tail = (1 - confidence) / 2;
	return { measured, low: quantile(sorted, tail), high: quantile(sorted, 1 - tail) };
}

function subtract(a: number | null, b: number | null): number | null {
	return a === null || b === null ? null : a - b;
}

/**
 * Percentile intervals from a circular block bootstrap of the daily returns of a strategy and of a
 * baseline on the same days.
 */
export function bootstrapSharpe(
	strategy: ReadonlyArray<number>,
	baseline: ReadonlyArray<number>,
	{ draws, blockDays, confidence }: BootstrapSettings,
	seed: number,
): BootstrapIntervals {
	if (strategy.length !== baseline.length) {
		throw new Error("The bootstrap needs returns for the same days");
	}
	const settings = { draws, blockDays, confidence };
	if (strategy.length <= blockDays) {
		return { ...settings, sharpe: null, sharpeDifference: null };
	}
	const random = createRandom(seed);
	const drawn = Array.from({ length: draws }, () => {
		const days = drawBlocks(strategy.length, blockDays, random);
		const sharpe = sharpeOn(strategy, days);
		return { sharpe, difference: subtract(sharpe, sharpeOn(baseline, days)) };
	});
	const measured = sharpeRatio(strategy);
	return {
		...settings,
		sharpe: toInterval(
			measured,
			drawn.map(({ sharpe }) => sharpe),
			confidence,
		),
		sharpeDifference: toInterval(
			subtract(measured, sharpeRatio(baseline)),
			drawn.map(({ difference }) => difference),
			confidence,
		),
	};
}

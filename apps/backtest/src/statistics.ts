import { createRandom } from "./random-timing.ts";

/** Annualized over 365 days, with a zero risk-free rate. */
export function sharpeRatio(returns: ReadonlyArray<number>): number {
	const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
	const variance =
		returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
	return (mean / Math.sqrt(variance)) * Math.sqrt(365);
}

/**
 * 95% interval of a statistic of row numbers, from a circular block bootstrap. Pass paired
 * series through `statistic` so that every draw keeps the same days for both.
 */
export function blockBootstrapInterval(options: {
	length: number;
	blockLength: number;
	draws: number;
	seed: number;
	statistic: (rows: ReadonlyArray<number>) => number;
}): [number, number] {
	const { length, blockLength, draws, seed, statistic } = options;
	const random = createRandom(seed);
	const values = Array.from({ length: draws }, () => {
		const rows: Array<number> = [];
		while (rows.length < length) {
			const start = Math.floor(random() * length);
			for (let step = 0; step < blockLength && rows.length < length; step++) {
				rows.push((start + step) % length);
			}
		}
		return statistic(rows);
	}).toSorted((left, right) => left - right);
	const at = (share: number) => values[Math.floor(share * (draws - 1))] ?? Number.NaN;
	return [at(0.025), at(0.975)];
}

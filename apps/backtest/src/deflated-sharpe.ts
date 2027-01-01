import { average, DAYS_PER_YEAR, ratio, sampleVariance, sharpeRatio } from "./metrics.ts";
import type { Registration } from "./registration.ts";

const EULER_MASCHERONI = 0.577215664901533;

/** Beyond this many standard deviations the normal distribution is 0 or 1 to 15 digits. */
const NORMAL_LIMIT = 8;

export interface ReturnStatistics {
	/** Mean over sample standard deviation of daily returns, not annualized. */
	dailySharpe: number;
	/** Number of daily returns, `T`. */
	dayCount: number;
	skewness: number;
	/** Not reduced by 3, so it is 3 for a normal distribution. */
	kurtosis: number;
}

export interface TrialCount {
	/** Assumed number of independent strategies tried, earlier ones included. */
	count: number;
	/** Annualized Sharpe ratio expected of the best of that many strategies without any edge. */
	luckySharpe: number;
	/**
	 * The Deflated Sharpe Ratio: the probability that the true Sharpe ratio is above `luckySharpe`.
	 * Null when it is undefined.
	 */
	probability: number | null;
}

export interface DeflatedSharpe extends ReturnStatistics {
	/**
	 * Sample variance of the daily Sharpe ratios of the variants tried. Null with fewer than two
	 * defined ratios.
	 */
	observedVariance: number | null;
	/** The larger of `observedVariance` and `1/(T-1)`. */
	usedVariance: number;
	trials: Array<TrialCount>;
}

/** Cumulative standard normal distribution: `1/2 + density(x) * (x + x^3/3 + x^5/(3*5) + ...)`. */
function normalCdf(x: number): number {
	if (Math.abs(x) > NORMAL_LIMIT) {
		return x > 0 ? 1 : 0;
	}
	let term = x;
	let series = x;
	for (let divisor = 3; Math.abs(term) > Number.EPSILON * Math.abs(series); divisor += 2) {
		term *= (x * x) / divisor;
		series += term;
	}
	return 0.5 + (series * Math.exp((-x * x) / 2)) / Math.sqrt(2 * Math.PI);
}

/** Inverse of `normalCdf`, by bisection. */
function normalQuantile(probability: number): number {
	let low = -NORMAL_LIMIT;
	let high = NORMAL_LIMIT;
	for (let step = 0; step < 60; step += 1) {
		const middle = (low + high) / 2;
		if (normalCdf(middle) < probability) {
			low = middle;
		} else {
			high = middle;
		}
	}
	return (low + high) / 2;
}

/**
 * Daily Sharpe ratio expected of the best of `trials` independent strategies without any edge, by
 * Bailey and López de Prado (2014). `variance` is that of the daily Sharpe ratio across strategies,
 * and `trials` is at least 2.
 */
export function expectedLuckySharpe(variance: number, trials: number): number {
	return (
		Math.sqrt(variance) *
		((1 - EULER_MASCHERONI) * normalQuantile(1 - 1 / trials) +
			EULER_MASCHERONI * normalQuantile(1 - 1 / (trials * Math.E)))
	);
}

/**
 * Probability that the true daily Sharpe ratio is above `threshold`, corrected for the length,
 * skewness and kurtosis of the sample. It treats the days as independent. Null when it is undefined.
 */
export function sharpeProbability(
	{ dailySharpe, dayCount, skewness, kurtosis }: ReturnStatistics,
	threshold: number,
): number | null {
	const deviation = Math.sqrt(1 - skewness * dailySharpe + ((kurtosis - 1) / 4) * dailySharpe ** 2);
	const score = ratio((dailySharpe - threshold) * Math.sqrt(dayCount - 1), deviation);
	return score === null ? null : normalCdf(score);
}

/**
 * Deflates the Sharpe ratio of these daily returns for each registered number of trials.
 * `variantSharpes` holds the annualized Sharpe ratio of every variant tried. Null when the returns
 * have no Sharpe ratio.
 */
export function deflateSharpe(
	returns: ReadonlyArray<number>,
	variantSharpes: ReadonlyArray<number | null>,
	{ trialCounts }: Pick<Registration["deflatedSharpe"], "trialCounts">,
): DeflatedSharpe | null {
	const sharpe = sharpeRatio(returns);
	if (sharpe === null) {
		return null;
	}
	const mean = average(returns);
	const moment = (power: number) => average(returns.map((value) => (value - mean) ** power));
	const statistics: ReturnStatistics = {
		dailySharpe: sharpe / Math.sqrt(DAYS_PER_YEAR),
		dayCount: returns.length,
		skewness: moment(3) / moment(2) ** 1.5,
		kurtosis: moment(4) / moment(2) ** 2,
	};
	const defined = variantSharpes.filter((value) => value !== null);
	const observedVariance = defined.length < 2 ? null : sampleVariance(defined) / DAYS_PER_YEAR;
	const usedVariance = Math.max(observedVariance ?? 0, 1 / (returns.length - 1));
	return {
		...statistics,
		observedVariance,
		usedVariance,
		trials: trialCounts.map((count) => {
			const dailyLuckySharpe = expectedLuckySharpe(usedVariance, count);
			return {
				count,
				luckySharpe: dailyLuckySharpe * Math.sqrt(DAYS_PER_YEAR),
				probability: sharpeProbability(statistics, dailyLuckySharpe),
			};
		}),
	};
}

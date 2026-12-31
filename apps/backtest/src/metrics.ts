import type { OrderSide } from "@crypto-bot-edge/core";
import { Decimal, utcDay, ZERO } from "@crypto-bot-edge/core";

export const DAYS_PER_YEAR = 365;

/** One UTC day of an account. Equity is in the quote asset, and exposure is a fraction of it. */
export interface DailyRecord {
	/** UTC epoch ms at 00:00 UTC. */
	day: number;
	/** After the fills at 00:35 UTC. */
	decisionEquity: number;
	/** With every position held after the fills at its lowest price of the day. */
	lowEquity: number;
	/** At 23:59 UTC. */
	closeEquity: number;
	decisionExposure: number;
	closeExposure: number;
	/** Whether the day ends with a position that is not dust. */
	isInvested: boolean;
}

/** One filled order or one settlement. Amounts are in the quote asset. */
export interface Fill {
	/** UTC epoch ms. */
	time: number;
	instrumentId: string;
	side: OrderSide;
	/** Quantity times fill price. */
	value: Decimal;
	fee: Decimal;
	/** Value lost to the spread, slippage and rounding, compared with the quoted mid price. */
	slippage: Decimal;
	/** True when the exchange closed a delisted position. That is not a trade. */
	isSettlement: boolean;
}

export interface AccountHistory {
	initialEquity: number;
	/** Consecutive days, oldest first. */
	days: ReadonlyArray<DailyRecord>;
	fills: ReadonlyArray<Fill>;
}

/**
 * Rates are fractions, after all costs. A ratio is null when it is undefined, for example
 * without any loss. Daily returns come from the equity at 23:59 UTC, the risk-free rate is 0, and
 * a year has 365 days.
 */
export interface PeriodMetrics {
	/** Both days are included, as `YYYY-MM-DD` in UTC. */
	firstDay: string;
	lastDay: string;
	netReturn: number;
	/** Compound annual growth rate. Extrapolated when the period is shorter than a year. */
	cagr: number;
	/** Mean over sample standard deviation of daily returns, times `sqrt(365)`. */
	sharpe: number | null;
	/** Mean over the root mean square of the negative daily returns, times `sqrt(365)`. */
	sortino: number | null;
	/** CAGR over maximum drawdown. */
	calmar: number | null;
	/** Largest fall from a peak at 00:35 or 23:59 UTC. The peak starts at the first equity. */
	maxDrawdown: number;
	/**
	 * Like `maxDrawdown`, but also with all positions at their lowest price of the day at once. That
	 * price may be older than the position.
	 */
	pessimisticDrawdown: number;
	/** Value of all buys and sales per year, over average equity. Settlements do not count. */
	turnover: number;
	/** Fees, spread and slippage per year, over average equity. Includes the fees of settlements. */
	costDrag: number;
	/** Completely filled orders. Settlements do not count. */
	tradeCount: number;
	/** Share of days that end with a position that is not dust. */
	timeInvested: number;
	averageExposure: number;
	/** In the quote asset. Includes the fees of settlements. */
	fees: string;
}

/** UTC epoch ms at 00:00 UTC. */
export interface Span {
	/** Inclusive. Defaults to the first day. */
	from?: number;
	/** Exclusive. Defaults to the end of the last day. */
	to?: number;
}

function sum(values: ReadonlyArray<number>): number {
	return values.reduce((total, value) => total + value, 0);
}

export function average(values: ReadonlyArray<number>): number {
	return sum(values) / values.length;
}

/** With a divisor of one less than the number of values. */
export function sampleVariance(values: ReadonlyArray<number>): number {
	const mean = average(values);
	return sum(values.map((value) => (value - mean) ** 2)) / (values.length - 1);
}

/** Null unless the denominator is above 0. */
export function ratio(numerator: number, denominator: number): number | null {
	return denominator > 0 ? numerator / denominator : null;
}

/**
 * Mean over sample standard deviation of daily returns, times `sqrt(365)`. Null when the returns do
 * not vary, or when there are fewer than two.
 */
export function sharpeRatio(returns: ReadonlyArray<number>): number | null {
	const deviation = Math.sqrt(sampleVariance(returns));
	return ratio(average(returns) * Math.sqrt(DAYS_PER_YEAR), deviation);
}

/** One return for each day of the account, as a fraction, from the equity at 23:59 UTC. */
export function dailyReturns({
	initialEquity,
	days,
}: Pick<AccountHistory, "initialEquity" | "days">): Array<number> {
	const equities = [initialEquity, ...days.map(({ closeEquity }) => closeEquity)];
	return equities.slice(1).map((equity, index) => equity / (equities[index] ?? Number.NaN) - 1);
}

/** Calculated in decimals, because a fall of exactly the drawdown limit must not round below it. */
function measureDrawdowns(initialEquity: number, days: ReadonlyArray<DailyRecord>) {
	let peak = new Decimal(initialEquity);
	let maxDrawdown = ZERO;
	let pessimisticDrawdown = ZERO;
	const fallTo = (equity: number) => peak.minus(equity).div(peak);
	for (const { decisionEquity, lowEquity, closeEquity } of days) {
		peak = Decimal.max(peak, decisionEquity);
		maxDrawdown = Decimal.max(maxDrawdown, fallTo(decisionEquity));
		pessimisticDrawdown = Decimal.max(pessimisticDrawdown, fallTo(lowEquity));
		peak = Decimal.max(peak, closeEquity);
		maxDrawdown = Decimal.max(maxDrawdown, fallTo(closeEquity));
	}
	return {
		maxDrawdown: maxDrawdown.toNumber(),
		pessimisticDrawdown: Decimal.max(maxDrawdown, pessimisticDrawdown).toNumber(),
	};
}

/**
 * Measures the days of a span as if the account had started with them: equity and its peak start at
 * the last close before the span. Returns null when the span contains no day.
 */
export function measure(history: AccountHistory, span: Span = {}): PeriodMetrics | null {
	const { from = -Infinity, to = Infinity } = span;
	const days = history.days.filter(({ day }) => day >= from && day < to);
	const [first] = days;
	const last = days.at(-1);
	if (!first || !last) {
		return null;
	}
	const initialEquity =
		history.days.findLast(({ day }) => day < first.day)?.closeEquity ?? history.initialEquity;
	const fills = history.fills.filter(({ time }) => time >= from && time < to);
	const trades = fills.filter(({ isSettlement }) => !isSettlement);

	const returns = dailyReturns({ initialEquity, days });
	const downside = Math.sqrt(average(returns.map((value) => Math.min(value, 0) ** 2)));
	const annualMean = average(returns) * Math.sqrt(DAYS_PER_YEAR);

	const growth = last.closeEquity / initialEquity;
	const cagr = growth ** (DAYS_PER_YEAR / days.length) - 1;
	const drawdowns = measureDrawdowns(initialEquity, days);
	const averageEquity = average(days.map(({ closeEquity }) => closeEquity));
	const perYear = (amount: Decimal) =>
		((amount.toNumber() / averageEquity) * DAYS_PER_YEAR) / days.length;
	const fees = fills.reduce((total, { fee }) => total.plus(fee), ZERO);
	const slippage = fills.reduce((total, fill) => total.plus(fill.slippage), ZERO);

	return {
		firstDay: utcDay(first.day),
		lastDay: utcDay(last.day),
		netReturn: growth - 1,
		cagr,
		sharpe: sharpeRatio(returns),
		sortino: ratio(annualMean, downside),
		calmar: ratio(cagr, drawdowns.maxDrawdown),
		...drawdowns,
		turnover: perYear(trades.reduce((total, { value }) => total.plus(value), ZERO)),
		costDrag: perYear(fees.plus(slippage)),
		tradeCount: trades.length,
		timeInvested: days.filter(({ isInvested }) => isInvested).length / days.length,
		averageExposure: average(
			days.flatMap(({ decisionExposure, closeExposure }) => [decisionExposure, closeExposure]),
		),
		fees: fees.toFixed(2),
	};
}

/** Metrics of each UTC year with at least one day, by year. */
export function measureYears(history: AccountHistory): Record<string, PeriodMetrics> {
	const years = new Set(history.days.map(({ day }) => new Date(day).getUTCFullYear()));
	return Object.fromEntries(
		[...years].flatMap((year) => {
			const metrics = measure(history, {
				from: Date.UTC(year, 0, 1),
				to: Date.UTC(year + 1, 0, 1),
			});
			return metrics ? [[String(year), metrics] as const] : [];
		}),
	);
}

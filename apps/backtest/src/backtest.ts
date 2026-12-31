import type {
	Clock,
	CycleRecord,
	MarketData,
	Strategy,
	TradingAccountConfig,
} from "@crypto-bot-edge/core";
import {
	AccountEngine,
	createStrategy,
	DAY_MS,
	Decimal,
	MemoryAccountStore,
	midPrice,
	utcDay,
	ZERO,
} from "@crypto-bot-edge/core";
import { MemoryPaperStore, PaperExchange } from "@crypto-bot-edge/exchanges";

const HOUR_MS = 3_600_000;
/** Fills happen this long after a candle closes, so never at the price that was decided on. */
export const DECISION_DELAY_MS = 5 * 60_000;
/** One tick per hour. */
const HOURLY_TICKS = Array.from({ length: 24 }, (_, hour) => hour * HOUR_MS + DECISION_DELAY_MS);

export interface BacktestOptions {
	config: TradingAccountConfig;
	createMarketData(clock: Clock): MarketData;
	/** Engine ticks as milliseconds after 00:00 UTC, ascending. Hourly when left out. */
	tickOffsets?: ReadonlyArray<number>;
	/** UTC epoch ms, inclusive. */
	from: number;
	/** UTC epoch ms, exclusive. */
	to: number;
}

export interface BacktestResult {
	/** All rates are fractions, after fees, spread and slippage. */
	netReturn: number;
	maxDrawdown: number;
	/** Annualized over 365 days from daily returns, with a zero risk-free rate. */
	sharpe: number | null;
	averageExposure: number;
	tradeCount: number;
	blockedOrRejectedCount: number;
	fees: string;
	finalEquity: string;
}

export interface Point {
	/** UTC calendar day, `YYYY-MM-DD`. */
	day: string;
	equity: number;
	exposure: number;
}

export interface Simulation {
	/** One point per tick. */
	curve: Array<Point>;
	cycles: Array<CycleRecord>;
	summary: BacktestResult;
	/** Profit after costs by instrument id, in the quote asset. */
	profitByInstrument: Record<string, number>;
}

export function summarizeCurve(curve: ReadonlyArray<Point>, initialEquity: number) {
	const lastByDay = new Map(curve.map((point) => [point.day, point.equity]));
	const dailyEquity = [initialEquity, ...lastByDay.values()];
	const returns = dailyEquity
		.slice(1)
		.map((equity, index) => equity / (dailyEquity[index] ?? 0) - 1);
	const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
	const variance =
		returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
	let peak = initialEquity;
	let maxDrawdown = 0;
	for (const { equity } of curve) {
		peak = Math.max(peak, equity);
		maxDrawdown = Math.max(maxDrawdown, 1 - equity / peak);
	}
	return {
		netReturn: (curve.at(-1)?.equity ?? initialEquity) / initialEquity - 1,
		maxDrawdown,
		sharpe: variance > 0 ? (mean / Math.sqrt(variance)) * Math.sqrt(365) : null,
		averageExposure: curve.reduce((sum, point) => sum + point.exposure, 0) / curve.length,
	};
}

/** Runs the same engine as the bot against a simulated clock. */
export async function simulate(
	options: BacktestOptions,
	strategy: Strategy = createStrategy(options.config.strategy),
): Promise<Simulation> {
	const { config, from, to, tickOffsets = HOURLY_TICKS } = options;
	if (to - from < 2 * DAY_MS) {
		throw new Error("A backtest needs at least two days");
	}
	let now = from;
	const clock = { now: () => now };
	const marketData = options.createMarketData(clock);
	const store = new MemoryAccountStore();
	const exchange = new PaperExchange({
		marketData,
		store: new MemoryPaperStore(),
		...config.paper,
	});
	const engine = new AccountEngine({ config, strategy, marketData, exchange, store, clock });

	const curve: Array<Point> = [];
	for (let day = from; day < to; day += DAY_MS) {
		for (const offset of tickOffsets) {
			now = day + offset;
			await engine.tick();
			const { equity, cash } = await exchange.getSnapshot();
			curve.push({
				day: utcDay(now),
				equity: equity.toNumber(),
				exposure: equity.minus(cash).div(equity).toNumber(),
			});
		}
	}

	const orders = [...store.orders.values()];
	const { equity, positions } = await exchange.getSnapshot();
	const profit = new Map<string, Decimal>();
	for (const quote of await marketData.getQuotes([...positions.keys()])) {
		const quantity = positions.get(quote.instrumentId) ?? ZERO;
		profit.set(quote.instrumentId, quantity.times(midPrice(quote)));
	}
	for (const order of orders.filter((candidate) => candidate.averagePrice !== null)) {
		const value = new Decimal(order.filledQuantity).times(order.averagePrice ?? 0);
		const cashFlow = (order.side === "buy" ? value.neg() : value).minus(order.fee);
		profit.set(order.instrumentId, (profit.get(order.instrumentId) ?? ZERO).plus(cashFlow));
	}
	return {
		curve,
		cycles: [...store.cycles.values()],
		profitByInstrument: Object.fromEntries(
			[...profit].map(([instrumentId, value]) => [instrumentId, value.toNumber()]),
		),
		summary: {
			...summarizeCurve(curve, config.paper.initialCash.toNumber()),
			tradeCount: orders.filter((order) => order.status === "filled").length,
			blockedOrRejectedCount: orders.filter(
				(order) => order.status === "blocked" || order.status === "rejected",
			).length,
			fees: orders.reduce((sum, order) => sum.plus(new Decimal(order.fee)), ZERO).toFixed(2),
			finalEquity: equity.toFixed(2),
		},
	};
}

export async function runBacktest(
	options: BacktestOptions,
	strategy?: Strategy,
): Promise<BacktestResult> {
	return (await simulate(options, strategy)).summary;
}

/** Its targets follow relative prices, so a portfolio bought in equal parts needs no rebalancing. */
export function createBuyAndHoldStrategy({
	universe,
	interval,
}: Pick<Strategy, "universe" | "interval">): Strategy {
	return {
		id: "buy-and-hold",
		version: "1",
		interval,
		universe,
		lookback: 1,
		decide: ({ candles, state }) => {
			const closes = universe.map((id) => candles.get(id)?.at(-1)?.close ?? Number.NaN);
			const entryCloses = Array.isArray(state) ? state.map(Number) : closes;
			const growth = closes.map((close, index) => close / (entryCloses[index] ?? Number.NaN));
			const total = growth.reduce((sum, value) => sum + value, 0);
			return {
				targets: new Map(universe.map((id, index) => [id, (growth[index] ?? 0) / total])),
				state: entryCloses,
			};
		},
	};
}

/** Benchmarks run without risk limits, so that nothing but their own rule shapes them. */
export function withoutRiskLimits(options: BacktestOptions): BacktestOptions {
	const { config } = options;
	const unlimited = new Decimal(1);
	const risk = {
		...config.risk,
		maxPositionWeight: unlimited,
		maxGrossExposure: unlimited,
		maxDailyLoss: unlimited,
	};
	return { ...options, config: { ...config, risk } };
}

/** Benchmark: the same universe bought in equal parts at the start, without risk limits. */
export async function runBuyAndHold(options: BacktestOptions): Promise<BacktestResult> {
	return runBacktest(
		withoutRiskLimits(options),
		createBuyAndHoldStrategy(createStrategy(options.config.strategy)),
	);
}

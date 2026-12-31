import type {
	CycleRecord,
	OrderRecord,
	OrderReport,
	Strategy,
	TradingAccountConfig,
} from "@crypto-bot-edge/core";
import {
	AccountEngine,
	createStrategy,
	DAY_MS,
	Decimal,
	MemoryAccountStore,
	utcDay,
	ZERO,
} from "@crypto-bot-edge/core";
import {
	FILL_OFFSET_MS,
	MemoryPaperStore,
	PaperExchange,
	RecordedMarketData,
	VALUATION_OFFSET_MS,
} from "@crypto-bot-edge/exchanges";
import { z } from "zod";
import type { Dataset } from "./dataset.ts";
import { listCandidates, toRecordedInstruments } from "./dataset.ts";

export interface BacktestOptions {
	config: TradingAccountConfig;
	dataset: Dataset;
	/** Smallest order value for every instrument, in the quote asset. */
	orderMinimum: string;
	/** UTC epoch ms at 00:00 UTC, inclusive. */
	from: number;
	/** UTC epoch ms at 00:00 UTC, exclusive. */
	to: number;
}

export interface BacktestResult {
	/** All rates are fractions, after fees, spread and slippage. */
	netReturn: number;
	maxDrawdown: number;
	/**
	 * Time of the first breach of the drawdown limit, ISO 8601 in UTC, or null without one. The
	 * bot would have stopped opening positions here; the backtest trades on.
	 */
	drawdownLimitHitAt: string | null;
	/** Annualized over 365 days from daily returns, with a zero risk-free rate. */
	sharpe: number | null;
	averageExposure: number;
	tradeCount: number;
	blockedOrRejectedCount: number;
	/**
	 * Days on which an instrument of the universe or a held one could not be traded, summed over
	 * instruments. Days before a listing or after a delisting do not count.
	 */
	haltedDays: number;
	/** Includes the fees of settlements. */
	fees: string;
	finalEquity: string;
}

interface Point {
	day: string;
	equity: number;
	exposure: number;
}

function summarizeCurve(curve: ReadonlyArray<Point>, initialEquity: number) {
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

export interface Simulation {
	result: BacktestResult;
	orders: ReadonlyArray<OrderRecord>;
	cycles: ReadonlyArray<CycleRecord>;
	/** Positions that the exchange closed because their instrument was delisted, oldest first. */
	settlements: ReadonlyArray<OrderReport>;
}

/**
 * Runs the same engine as the bot against a simulated clock. Each day it decides and fills at
 * 00:35 UTC, and only values the account at 23:59 UTC. Before a decision, instruments that have
 * been without a candle for too long to return leave the universe, and the exchange settles
 * positions in them. Refuses real data: no run on it may
 * happen before the registered criteria can be checked.
 */
export async function simulate(
	options: BacktestOptions,
	strategy: Strategy = createStrategy(options.config.strategy),
): Promise<Simulation> {
	const { config, dataset, from, to } = options;
	if (dataset.kind !== "fixture") {
		throw new Error("Only fixture datasets can be backtested until registered runs exist");
	}
	if (from % DAY_MS !== 0 || to % DAY_MS !== 0 || to - from < 2 * DAY_MS) {
		throw new Error("A backtest needs at least two whole UTC days");
	}
	let now = from;
	const clock = { now: () => now };
	const marketData = new RecordedMarketData(
		toRecordedInstruments(dataset, options.orderMinimum),
		clock,
	);
	const store = new MemoryAccountStore();
	const exchange = new PaperExchange({
		marketData,
		store: new MemoryPaperStore(),
		lastPrices: store,
		...config.paper,
	});
	const engine = new AccountEngine({
		config,
		strategy,
		marketData,
		exchange,
		store,
		clock,
		universeSource: {
			getCandidates: async (monthStart) => listCandidates(dataset.instruments, monthStart),
		},
		enforceDrawdownLimit: false,
	});

	const curve: Array<Point> = [];
	const recordPoint = async () => {
		const { equity, cash } = await exchange.getSnapshot();
		curve.push({
			day: utcDay(now),
			equity: equity.toNumber(),
			exposure: equity.minus(cash).div(equity).toNumber(),
		});
	};
	const activeInstruments = async () => {
		const { positions } = await exchange.getSnapshot();
		return [...new Set([...engine.getUniverse(), ...positions.keys()])];
	};
	const settlements: Array<OrderReport> = [];
	const settleDelisted = async () => {
		for (const id of (await activeInstruments()).filter((active) =>
			marketData.isDelisted(active),
		)) {
			const report = await exchange.settleDelisted(id, `settlement:${id}:${utcDay(now)}`);
			if (report) {
				settlements.push(report);
			}
			engine.markDelisted(id);
		}
	};
	let haltedDays = 0;
	const countHalted = async () => {
		haltedDays += (await activeInstruments()).filter((id) => marketData.isHalted(id)).length;
	};
	for (let day = from; day < to; day += DAY_MS) {
		now = day + FILL_OFFSET_MS;
		await settleDelisted();
		await countHalted();
		await engine.tick();
		await recordPoint();
		now = day + VALUATION_OFFSET_MS;
		await engine.markToMarket();
		await recordPoint();
	}

	const orders = [...store.orders.values()];
	const { equity } = await exchange.getSnapshot();
	const breach = store.events.find(({ type }) => type === "drawdown-limit-hit");
	const result = {
		...summarizeCurve(curve, config.paper.initialCash.toNumber()),
		drawdownLimitHitAt: breach ? new Date(breach.time).toISOString() : null,
		tradeCount: orders.filter((order) => order.status === "filled").length,
		blockedOrRejectedCount: orders.filter(
			(order) => order.status === "blocked" || order.status === "rejected",
		).length,
		haltedDays,
		fees: [...orders, ...settlements]
			.reduce((sum, { fee }) => sum.plus(new Decimal(fee)), ZERO)
			.toFixed(2),
		finalEquity: equity.toFixed(2),
	};
	return { result, orders, cycles: [...store.cycles.values()], settlements };
}

export async function runBacktest(options: BacktestOptions): Promise<BacktestResult> {
	return (await simulate(options)).result;
}

/** First and newest close by instrument id, or null while there has been none. */
const buyAndHoldStateSchema = z.record(
	z.string(),
	z.strictObject({ entryClose: z.number().nullable(), close: z.number().nullable() }),
);

/**
 * Its targets follow relative prices, so a portfolio bought in equal parts needs no rebalancing.
 * The part of an instrument without a candle, or of a delisted one, stays reserved for it.
 */
function createBuyAndHoldStrategy({ universe, interval }: Strategy): Strategy {
	if (universe.kind !== "fixed") {
		throw new Error("Buy and hold needs a fixed universe");
	}
	const { instrumentIds } = universe;
	return {
		id: "buy-and-hold",
		version: "1",
		parameters: null,
		interval,
		universe,
		history: { withState: 1, withoutState: 1 },
		decide: ({ candles, state }) => {
			const previous = buyAndHoldStateSchema.parse(state ?? {});
			const holdings = instrumentIds.map((id) => {
				const close = candles.get(id)?.at(-1)?.close ?? previous[id]?.close ?? null;
				return { id, entryClose: previous[id]?.entryClose ?? close, close };
			});
			const growth = new Map(
				holdings.map(({ id, entryClose, close }) => [
					id,
					entryClose === null || close === null ? 1 : close / entryClose,
				]),
			);
			const total = [...growth.values()].reduce((sum, value) => sum + value, 0);
			return {
				targets: new Map([...growth].map(([id, value]) => [id, value / total])),
				state: Object.fromEntries(
					holdings.map(({ id, entryClose, close }) => [id, { entryClose, close }]),
				),
			};
		},
	};
}

/** Benchmark: the same universe bought in equal parts at the start, without risk limits. */
export async function runBuyAndHold(options: BacktestOptions): Promise<BacktestResult> {
	const { config } = options;
	const unlimited = new Decimal(1);
	const risk = {
		...config.risk,
		maxPositionWeight: unlimited,
		maxGrossExposure: unlimited,
		maxDailyLoss: unlimited,
		maxUnpricedWeight: unlimited,
	};
	const { result } = await simulate(
		{ ...options, config: { ...config, risk } },
		createBuyAndHoldStrategy(createStrategy(config.strategy)),
	);
	return result;
}

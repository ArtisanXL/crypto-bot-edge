import type {
	AccountEvent,
	AccountSnapshot,
	CycleRecord,
	OrderRecord,
	OrderReport,
	OrderStatus,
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
import type { AccountHistory, DailyRecord, Fill, PeriodMetrics } from "./metrics.ts";
import { measure, measureYears } from "./metrics.ts";

export interface BacktestOptions {
	config: TradingAccountConfig;
	dataset: Dataset;
	/** Smallest order value for every instrument, in the quote asset. */
	orderMinimum: string;
	/** UTC epoch ms at 00:00 UTC, inclusive. */
	from: number;
	/** UTC epoch ms at 00:00 UTC, exclusive. */
	to: number;
	/**
	 * Whole days by which every target is late, exits and reselections included. The account holds
	 * only cash until the first late target. Defaults to 0.
	 */
	delayDays?: number;
}

/** What one instrument contributed. Amounts are in the quote asset. */
export interface InstrumentResult {
	/**
	 * After all costs, with an open position at its last price. The profits of all instruments add
	 * up to the profit of the account.
	 */
	netProfit: string;
	/** Includes the fee of a settlement. */
	fees: string;
	tradeCount: number;
}

export interface BacktestResult extends PeriodMetrics {
	finalEquity: string;
	/**
	 * Time of the first breach of the drawdown limit, ISO 8601 in UTC, or null without one. The
	 * bot would have stopped opening positions here; the backtest trades on.
	 */
	drawdownLimitHitAt: string | null;
	/** Orders that the risk layer refused, or held back until they were outdated. */
	blockedOrders: number;
	/** Orders that the exchange refused, such as a sale of a halted instrument. */
	rejectedOrders: number;
	/**
	 * Changes in the number of long models that waited because the trade was below the order
	 * minimum. Consecutive cycles of waiting count as one change.
	 */
	changesDelayedByMinimum: number;
	/** Days on which the newest candle of an instrument was missing, summed over instruments. */
	frozenDays: number;
	/**
	 * Days on which an instrument of the universe or a held one could not be traded, summed over
	 * instruments. Days before a listing or after a delisting do not count.
	 */
	haltedDays: number;
	byYear: Record<string, PeriodMetrics>;
	/** Every instrument that was ever traded, by id. */
	byInstrument: Record<string, InstrumentResult>;
}

export interface Simulation {
	result: BacktestResult;
	orders: ReadonlyArray<OrderRecord>;
	cycles: ReadonlyArray<CycleRecord>;
	/** Positions that the exchange closed because their instrument was delisted, oldest first. */
	settlements: ReadonlyArray<OrderReport>;
	/** What the metrics of any part of the period are measured from. */
	history: AccountHistory;
}

const plannedCycleSchema = z.object({ changesBelowMinimum: z.array(z.string()) });
const postponedDecisionSchema = z.object({ missing: z.array(z.string()) });

function countDelayedChanges(events: ReadonlyArray<AccountEvent>): number {
	let count = 0;
	let waiting = new Set<string>();
	for (const { data } of events.filter(({ type }) => type === "cycle-planned")) {
		const { changesBelowMinimum } = plannedCycleSchema.parse(data);
		count += changesBelowMinimum.filter((id) => !waiting.has(id)).length;
		waiting = new Set(changesBelowMinimum);
	}
	return count;
}

function countFrozenDays(events: ReadonlyArray<AccountEvent>): number {
	return events.reduce((count, { type, data }) => {
		if (type === "decision-postponed") {
			return count + postponedDecisionSchema.parse(data).missing.length;
		}
		return type === "instrument-frozen" ? count + 1 : count;
	}, 0);
}

function exposureOf({ equity, cash }: AccountSnapshot): number {
	return equity.minus(cash).div(equity).toNumber();
}

function measureInstruments(
	fills: ReadonlyArray<Fill>,
	{ positions, valuations }: AccountSnapshot,
): Record<string, InstrumentResult> {
	const ids = [...new Set(fills.map(({ instrumentId }) => instrumentId))].toSorted();
	return Object.fromEntries(
		ids.map((id) => {
			const own = fills.filter(({ instrumentId }) => instrumentId === id);
			const openValue = (positions.get(id) ?? ZERO).times(valuations.get(id)?.price ?? ZERO);
			const netProfit = own.reduce(
				(profit, { side, value, fee }) =>
					(side === "buy" ? profit.minus(value) : profit.plus(value)).minus(fee),
				openValue,
			);
			return [
				id,
				{
					netProfit: netProfit.toFixed(2),
					fees: own.reduce((sum, { fee }) => sum.plus(fee), ZERO).toFixed(2),
					tradeCount: own.filter(({ isSettlement }) => !isSettlement).length,
				},
			];
		}),
	);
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
	const { config, dataset, from, to, delayDays = 0 } = options;
	if (dataset.kind !== "fixture") {
		throw new Error("Only fixture datasets can be backtested until registered runs exist");
	}
	if (from % DAY_MS !== 0 || to % DAY_MS !== 0 || to - from < 2 * DAY_MS) {
		throw new Error("A backtest needs at least two whole UTC days");
	}
	if (!Number.isInteger(delayDays) || delayDays < 0) {
		throw new Error("Targets can only be late by whole days");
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
		decisionDelayMs: delayDays * DAY_MS,
	});

	const lows = new Map(
		dataset.instruments.map(({ id, candles }) => [
			id,
			new Map(candles.map(([openTime, , , low]) => [openTime, low])),
		]),
	);
	/** The lowest value of the account on `day`, if all its positions had their low at once. */
	const lowestEquity = (day: number, { equity, positions, valuations }: AccountSnapshot) =>
		[...positions].reduce((sum, [id, quantity]) => {
			const price = valuations.get(id)?.price ?? ZERO;
			const low = Decimal.min(price, lows.get(id)?.get(day) ?? price);
			return sum.minus(price.minus(low).times(quantity));
		}, equity);

	const days: Array<DailyRecord> = [];
	const fills: Array<Fill> = [];
	const recordFills = async () => {
		const filled = [...store.orders.values()].filter(
			(order) => order.createdAt === now && order.averagePrice !== null,
		);
		const quotes = await marketData.getQuotes(filled.map(({ instrumentId }) => instrumentId));
		const midPrices = new Map(quotes.map((quote) => [quote.instrumentId, midPrice(quote)]));
		for (const { instrumentId, side, averagePrice, filledQuantity, fee } of filled) {
			const price = new Decimal(averagePrice ?? 0);
			const mid = midPrices.get(instrumentId);
			if (!mid) {
				throw new Error(`No quote for a fill of ${instrumentId}`);
			}
			fills.push({
				time: now,
				instrumentId,
				side,
				value: price.times(filledQuantity),
				fee: new Decimal(fee),
				slippage: price.minus(mid).abs().times(filledQuantity),
				isSettlement: false,
			});
		}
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
				fills.push({
					time: now,
					instrumentId: id,
					side: "sell",
					value: (report.averagePrice ?? ZERO).times(report.filledQuantity),
					fee: report.fee,
					slippage: ZERO,
					isSettlement: true,
				});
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
		if (day - from >= delayDays * DAY_MS) {
			await engine.tick();
		} else {
			await engine.markToMarket();
		}
		await recordFills();
		const decided = await exchange.getSnapshot();
		now = day + VALUATION_OFFSET_MS;
		await engine.markToMarket();
		const closed = await exchange.getSnapshot();
		const dust = new Set(store.getLatestCycle()?.dust);
		days.push({
			day,
			decisionEquity: decided.equity.toNumber(),
			lowEquity: lowestEquity(day, decided).toNumber(),
			closeEquity: closed.equity.toNumber(),
			decisionExposure: exposureOf(decided),
			closeExposure: exposureOf(closed),
			isInvested: [...closed.positions.keys()].some((id) => !dust.has(id)),
		});
	}

	const orders = [...store.orders.values()];
	const history = { initialEquity: config.paper.initialCash.toNumber(), days, fills };
	const metrics = measure(history);
	if (!metrics) {
		throw new Error("The backtest has no days");
	}
	const snapshot = await exchange.getSnapshot();
	const breach = store.events.find(({ type }) => type === "drawdown-limit-hit");
	const countOrders = (...statuses: ReadonlyArray<OrderStatus>) =>
		orders.filter(({ status }) => statuses.includes(status)).length;
	const result: BacktestResult = {
		...metrics,
		finalEquity: snapshot.equity.toFixed(2),
		drawdownLimitHitAt: breach ? new Date(breach.time).toISOString() : null,
		blockedOrders: countOrders("blocked", "expired", "planned"),
		rejectedOrders: countOrders("rejected"),
		changesDelayedByMinimum: countDelayedChanges(store.events),
		frozenDays: countFrozenDays(store.events),
		haltedDays,
		byYear: measureYears(history),
		byInstrument: measureInstruments(fills, snapshot),
	};
	return { result, orders, cycles: [...store.cycles.values()], settlements, history };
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

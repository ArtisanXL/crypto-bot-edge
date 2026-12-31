import type { TradingAccountConfig } from "./config.ts";
import { Decimal } from "./decimal.ts";
import type { AccountSnapshot, Exchange, OrderReport } from "./exchange.ts";
import type { Candle, Instrument, MarketData, Quote } from "./market.ts";
import { isValidQuote, midPrice } from "./market.ts";
import type { PlanInput } from "./planner.ts";
import { planTrades } from "./planner.ts";
import type { RiskDay } from "./risk.ts";
import { evaluateOrder, markRiskDay } from "./risk.ts";
import type { AccountStore, CycleRecord, LastPrices, OrderRecord } from "./store.ts";
import { UNRESOLVED_STATUSES } from "./store.ts";
import type { JsonValue, Strategy } from "./strategy.ts";
import { assertValidTargets } from "./strategy.ts";
import type { Clock } from "./time.ts";
import { intervalMs, lastClosedOpenTime, utcDay } from "./time.ts";

export interface EngineDependencies {
	config: TradingAccountConfig;
	strategy: Strategy;
	marketData: MarketData;
	exchange: Exchange;
	store: AccountStore;
	clock: Clock;
}

interface AccountView {
	snapshot: AccountSnapshot;
	instruments: ReadonlyMap<string, Instrument>;
	/** Only valid quotes. */
	quotes: ReadonlyMap<string, Quote>;
	/**
	 * Mid prices. Covers the universe and every position, except instruments that never
	 * had a valid quote.
	 */
	lastPrices: ReadonlyMap<string, Decimal>;
	riskDay: RiskDay;
}

/** Deterministic, 32 lowercase hexadecimal characters. */
export async function createClientOrderId(parts: ReadonlyArray<string>): Promise<string> {
	const bytes = new TextEncoder().encode(JSON.stringify(parts));
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest).slice(0, 16)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

function assertCompleteCandles(
	instrumentId: string,
	candles: ReadonlyArray<Candle>,
	count: number,
	lastOpenTime: number,
	lengthMs: number,
): void {
	const isComplete =
		candles.length === count &&
		candles.every(
			(candle, index) => candle.openTime === lastOpenTime - (count - 1 - index) * lengthMs,
		);
	if (!isComplete) {
		throw new Error(`Incomplete candles for ${instrumentId}`);
	}
}

/**
 * Runs one trading account. Backtest, paper and live all use this class.
 *
 * `tick`, `cancelOpeningOrders` and `flatten` must never overlap; the host serializes them.
 * The kill switch setters are synchronous and may be called while a tick is in progress.
 */
export class AccountEngine {
	readonly #deps: EngineDependencies;

	constructor(deps: EngineDependencies) {
		this.#deps = deps;
	}

	/** Safe to repeat: a closed candle is decided once, and orders are submitted once. */
	async tick(): Promise<void> {
		await this.#reconcileOrders();
		await this.#loadView();
		await this.#executePlannedOrders();
		await this.#decide();
	}

	/** Records the account's equity for the risk limits. Makes no decision and sends no order. */
	async markToMarket(): Promise<void> {
		await this.#loadView();
	}

	engageKillSwitch(reason: string): void {
		const { store, clock } = this.#deps;
		store.setKillSwitch({ engaged: true, reason, changedAt: clock.now() });
		this.#record("kill-switch-engaged", { reason });
	}

	releaseKillSwitch(reason: string): void {
		const { store, clock } = this.#deps;
		store.setKillSwitch({ engaged: false, reason, changedAt: clock.now() });
		this.#record("kill-switch-released", { reason });
	}

	/** Leaves reducing orders, such as protective stops, in place. */
	async cancelOpeningOrders(): Promise<void> {
		const { exchange } = this.#deps;
		const openOrders = await exchange.getOpenOrders();
		for (const order of openOrders.filter((candidate) => !candidate.reduceOnly)) {
			await exchange.cancelOrder(order.instrumentId, order.clientOrderId);
			this.#record("order-cancel-requested", { clientOrderId: order.clientOrderId });
		}
		await this.#reconcileOrders();
	}

	/** Closes every position. The kill switch must be engaged first, so nothing reopens. */
	async flatten(): Promise<void> {
		const { store, clock } = this.#deps;
		if (!store.getKillSwitch().engaged) {
			throw new Error("Flatten requires an engaged kill switch");
		}
		await this.cancelOpeningOrders();
		const createdAt = clock.now();
		await this.#planCycle(
			{ id: `flatten:${createdAt}`, kind: "flatten", candleOpenTime: null, targets: {}, createdAt },
			{ minTradeWeight: new Decimal(0), frozen: new Set() },
			undefined,
		);
		await this.#executePlannedOrders();
	}

	async #decide(): Promise<void> {
		const { config, strategy, marketData, store, clock } = this.#deps;
		const createdAt = clock.now();
		const candleOpenTime = lastClosedOpenTime(createdAt, strategy.interval);
		const id = `${strategy.id}@${strategy.version}:${candleOpenTime}`;
		if (store.hasCycle(id)) {
			return;
		}
		const { universe } = strategy;
		const lengthMs = intervalMs(strategy.interval);
		const allCandles = await Promise.all(
			universe.map(async (instrumentId) => {
				const series = await marketData.getCandles({
					instrumentId,
					interval: strategy.interval,
					lastOpenTime: candleOpenTime,
					count: strategy.lookback,
				});
				return [instrumentId, series] as const;
			}),
		);
		const candles = new Map(
			allCandles.filter(([, series]) => series.at(-1)?.openTime === candleOpenTime),
		);
		const frozen = new Set(universe.filter((id) => !candles.has(id)));
		const graceEnd = candleOpenTime + lengthMs + config.execution.missingCandleGraceMs;
		if (frozen.size > 0 && createdAt < graceEnd) {
			return;
		}
		if (frozen.size > universe.length / 2) {
			this.#record("decision-postponed", { candleOpenTime, missing: [...frozen] });
			return;
		}
		for (const [instrumentId, series] of candles) {
			assertCompleteCandles(instrumentId, series, strategy.lookback, candleOpenTime, lengthMs);
		}
		const decision = strategy.decide({
			candleOpenTime,
			universe,
			candles,
			state: store.getStrategyState(),
		});
		const targets = new Map([...decision.targets].filter(([id]) => !frozen.has(id)));
		assertValidTargets(strategy, targets);
		await this.#planCycle(
			{
				id,
				kind: "rebalance",
				candleOpenTime,
				targets: Object.fromEntries(targets),
				createdAt,
			},
			{ minTradeWeight: config.execution.minTradeWeight, frozen },
			decision.state,
		);
		await this.#executePlannedOrders();
	}

	async #planCycle(
		cycle: CycleRecord,
		planning: Pick<PlanInput, "minTradeWeight" | "frozen">,
		strategyState: JsonValue | undefined,
	): Promise<void> {
		const { config, store } = this.#deps;
		const view = await this.#loadView();
		const trades = planTrades({
			targets: new Map(Object.entries(cycle.targets)),
			snapshot: view.snapshot,
			instruments: view.instruments,
			prices: view.lastPrices,
			cashBuffer: config.execution.cashBuffer,
			...planning,
		}).filter((trade) => trade.reduceOnly || view.quotes.has(trade.instrumentId));
		const orders = await Promise.all(
			trades.map(async (trade): Promise<OrderRecord> => ({
				clientOrderId: await createClientOrderId([
					config.id,
					cycle.id,
					trade.instrumentId,
					trade.reduceOnly ? "reduce" : "open",
				]),
				cycleId: cycle.id,
				instrumentId: trade.instrumentId,
				side: trade.side,
				quantity: trade.quantity.toString(),
				reduceOnly: trade.reduceOnly,
				status: "planned",
				reason: null,
				filledQuantity: "0",
				averagePrice: null,
				fee: "0",
				createdAt: cycle.createdAt,
				updatedAt: cycle.createdAt,
			})),
		);
		const superseded = store
			.getOrdersByStatus(["planned"])
			.map((order) => this.#withChanges(order, { status: "expired", reason: "superseded" }));
		store.saveCycle({ cycle, orders: [...superseded, ...orders], strategyState });
		for (const order of superseded) {
			this.#recordOrderUpdate(order);
		}
		this.#record("cycle-planned", {
			cycleId: cycle.id,
			targets: cycle.targets,
			orderCount: orders.length,
		});
		for (const instrumentId of planning.frozen) {
			this.#record("instrument-frozen", { cycleId: cycle.id, instrumentId });
		}
	}

	async #executePlannedOrders(): Promise<void> {
		const { config, store, clock, exchange } = this.#deps;
		for (const order of store.getOrdersByStatus(["planned"])) {
			const isOutdated = clock.now() - order.createdAt > config.execution.planTtlMs;
			if (isOutdated && !order.cycleId.startsWith("flatten:")) {
				this.#updateOrder(order, { status: "expired", reason: "plan-ttl" });
				continue;
			}
			const view = await this.#loadView();
			const quantity = new Decimal(order.quantity);
			const verdict = evaluateOrder(
				{
					instrumentId: order.instrumentId,
					side: order.side,
					quantity,
					reduceOnly: order.reduceOnly,
				},
				{
					limits: config.risk,
					snapshot: view.snapshot,
					instruments: view.instruments,
					quotes: view.quotes,
					lastPrices: view.lastPrices,
					now: clock.now(),
					killSwitchEngaged: store.getKillSwitch().engaged,
					dailyLossLimitHit: view.riskDay.lossLimitHit,
					hasUnresolvedOrders: store.getOrdersByStatus(UNRESOLVED_STATUSES).length > 0,
				},
			);
			if (!verdict.approved) {
				if (!verdict.retryable) {
					this.#updateOrder(order, { status: "blocked", reason: verdict.reason });
				}
				continue;
			}
			const submitting = this.#updateOrder(order, { status: "submitting" });
			try {
				const report = await exchange.submitOrder({
					clientOrderId: order.clientOrderId,
					instrumentId: order.instrumentId,
					side: order.side,
					quantity,
					reduceOnly: verdict.reducing,
				});
				this.#applyReport(submitting, report);
			} catch (error) {
				this.#updateOrder(submitting, { status: "unknown", reason: String(error) });
			}
		}
	}

	/** Never resubmits. An order whose fate is unclear is only ever looked up. */
	async #reconcileOrders(): Promise<void> {
		const { config, store, clock, exchange } = this.#deps;
		for (const order of store.getOrdersByStatus(UNRESOLVED_STATUSES)) {
			const report = await exchange.getOrder(order.instrumentId, order.clientOrderId);
			if (report) {
				this.#applyReport(order, report);
			} else if (clock.now() - order.updatedAt > config.execution.unknownOrderGraceMs) {
				this.#updateOrder(order, { status: "rejected", reason: "not-found-on-exchange" });
			}
		}
	}

	/** Reads the account from the exchange, and records its equity and the newest prices. */
	async #loadView(): Promise<AccountView> {
		const { config, strategy, marketData, exchange, store, clock } = this.#deps;
		const snapshot = await exchange.getSnapshot();
		const instrumentIds = [...new Set([...strategy.universe, ...snapshot.positions.keys()])];
		const [instruments, allQuotes] = await Promise.all([
			marketData.getInstruments(instrumentIds),
			marketData.getQuotes(instrumentIds),
		]);
		const quotes = allQuotes.filter(isValidQuote);
		const storedPrices = store.getLastPrices();
		const lastPrices: LastPrices = {
			...Object.fromEntries(
				Object.entries(storedPrices).filter(([id]) => instrumentIds.includes(id)),
			),
			...Object.fromEntries(
				quotes.map((quote) => [
					quote.instrumentId,
					{ price: midPrice(quote).toString(), timestamp: quote.timestamp },
				]),
			),
		};
		store.setLastPrices(lastPrices);
		const previous = store.getRiskDay();
		const riskDay = markRiskDay(
			previous,
			utcDay(clock.now()),
			snapshot.equity,
			config.risk.maxDailyLoss,
		);
		store.setRiskDay(riskDay);
		const wasHit = previous?.day === riskDay.day && previous.lossLimitHit;
		if (riskDay.lossLimitHit && !wasHit) {
			this.#record("daily-loss-limit-hit", { ...riskDay });
		}
		return {
			snapshot,
			instruments: new Map(instruments.map((instrument) => [instrument.id, instrument])),
			quotes: new Map(quotes.map((quote) => [quote.instrumentId, quote])),
			lastPrices: new Map(
				Object.entries(lastPrices).map(([id, { price }]) => [id, new Decimal(price)]),
			),
			riskDay,
		};
	}

	#applyReport(order: OrderRecord, report: OrderReport): void {
		const filledQuantity = report.filledQuantity.toString();
		if (order.status === report.status && order.filledQuantity === filledQuantity) {
			return;
		}
		this.#updateOrder(order, {
			status: report.status,
			reason: report.reason,
			filledQuantity,
			averagePrice: report.averagePrice?.toString() ?? null,
			fee: report.fee.toString(),
		});
	}

	#updateOrder(order: OrderRecord, changes: Partial<OrderRecord>): OrderRecord {
		const updated = this.#withChanges(order, changes);
		this.#deps.store.saveOrder(updated);
		this.#recordOrderUpdate(updated);
		return updated;
	}

	#withChanges(order: OrderRecord, changes: Partial<OrderRecord>): OrderRecord {
		return { ...order, ...changes, updatedAt: this.#deps.clock.now() };
	}

	#recordOrderUpdate(order: OrderRecord): void {
		this.#record("order-updated", {
			clientOrderId: order.clientOrderId,
			cycleId: order.cycleId,
			instrumentId: order.instrumentId,
			side: order.side,
			quantity: order.quantity,
			status: order.status,
			reason: order.reason,
			filledQuantity: order.filledQuantity,
			averagePrice: order.averagePrice,
			fee: order.fee,
		});
	}

	#record(type: string, data: Record<string, JsonValue>): void {
		this.#deps.store.appendEvent({ time: this.#deps.clock.now(), type, data });
	}
}

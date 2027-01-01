import type { OrderSide } from "./exchange.ts";
import type { DrawdownState, RiskDay } from "./risk.ts";
import type { JsonValue } from "./strategy.ts";
import type { UniverseRecord } from "./universe.ts";

/**
 * - `planned`: waiting for the risk layer, or to be submitted again because it was never sent.
 * - `submitting`: recorded, and possibly sent. `unknown`: sent, but the outcome is unclear.
 * - `blocked`: refused by the risk layer. `rejected`: refused by the exchange.
 * - `expired`: dropped before submission because the decision became outdated.
 */
export type OrderStatus =
	| "planned"
	| "submitting"
	| "unknown"
	| "open"
	| "filled"
	| "canceled"
	| "rejected"
	| "blocked"
	| "expired";

export const UNRESOLVED_STATUSES = ["submitting", "unknown", "open"] as const;

/** Decimal values are stored as strings. Times are UTC epoch ms. */
export interface OrderRecord {
	clientOrderId: string;
	cycleId: string;
	instrumentId: string;
	side: OrderSide;
	quantity: string;
	reduceOnly: boolean;
	status: OrderStatus;
	reason: string | null;
	filledQuantity: string;
	averagePrice: string | null;
	fee: string;
	/**
	 * Long-model count that the instrument reaches when this order fills completely. Absent in a
	 * rebalance of a strategy without counts, or when this order alone does not reach the target.
	 */
	executedCount?: number;
	createdAt: number;
	updatedAt: number;
}

export interface CycleRecord {
	id: string;
	kind: "rebalance" | "flatten";
	/** Open time of the candle that was decided on, or null for a flatten. */
	candleOpenTime: number | null;
	targets: Record<string, number>;
	/** Instruments held as dust, by id. Absent in cycles saved before dust was tracked. */
	dust?: Array<string>;
	createdAt: number;
}

export interface KillSwitchState {
	engaged: boolean;
	reason: string | null;
	changedAt: number | null;
	/**
	 * Present while a flatten is not finished. It is part of this state, so that every release, also
	 * one by an older version, ends it in the same write.
	 */
	flatten?: FlattenRequest;
}

export interface FlattenRequest {
	/** UTC epoch ms. */
	requestedAt: number;
}

export interface AccountEvent {
	time: number;
	type: string;
	data: Record<string, JsonValue>;
}

/** The newest known mid price of an instrument, kept for when it has no quote. */
export interface LastPrice {
	price: string;
	/** Exchange time of the quote that the price comes from, UTC epoch ms. */
	timestamp: number;
}

/** Last prices by instrument id. */
export type LastPrices = Record<string, LastPrice>;

/**
 * Long-model count last traded to, by instrument id. Absent means 0. Null means unknown, so
 * the next cycle trades to its target whatever the count is.
 */
export type ExecutedCounts = Record<string, number | null>;

/** Identifies what wrote a strategy state. */
export interface StrategyBinding {
	strategyId: string;
	version: string;
	/** Hash of the candle interval and the strategy's parameters. */
	parameterHash: string;
}

/** Strategy state, bound to the strategy that wrote it. */
export interface StrategyStateRecord extends StrategyBinding {
	/**
	 * Open time (UTC epoch ms) of the newest candle that the state includes, by instrument id.
	 * It stays behind while an instrument is frozen.
	 */
	lastCandleTimes: Record<string, number>;
	/** Value returned by the strategy. */
	state: JsonValue;
}

/** Everything that one cycle changes, saved as a unit. */
export interface CycleSave {
	cycle: CycleRecord;
	/** New orders, and existing orders that the cycle changes. */
	orders: ReadonlyArray<OrderRecord>;
	/** Leave undefined to keep the stored state. */
	strategyState?: StrategyStateRecord | undefined;
	/** Replaces all executed counts. Leave undefined to keep them. */
	executedCounts?: ExecutedCounts | undefined;
	/** Leave undefined to keep the stored universe. */
	universe?: UniverseRecord | undefined;
}

/**
 * Durable state of one trading account. Every write must be durable once it returns.
 * Values are copied, so changing a saved or loaded object never changes the store.
 */
export interface AccountStore {
	getKillSwitch(): KillSwitchState;
	/** Saves the state and existing orders that it changes or, when it throws, nothing. */
	setKillSwitch(state: KillSwitchState, orders?: ReadonlyArray<OrderRecord>): void;
	getRiskDay(): RiskDay | null;
	setRiskDay(day: RiskDay): void;
	getDrawdown(): DrawdownState | null;
	/** Null clears it, so that the next valid reading becomes the new peak. */
	setDrawdown(drawdown: DrawdownState | null): void;
	getLastPrices(): LastPrices;
	/** Replaces all last prices. */
	setLastPrices(prices: LastPrices): void;
	/** Null without a saved one. State saved before it was bound to a strategy is ignored. */
	getStrategyState(): StrategyStateRecord | null;
	getExecutedCounts(): ExecutedCounts;
	/** Null before the first reselection. A fixed universe is never stored. */
	getUniverse(): UniverseRecord | null;
	/** Ids of instruments that can never trade again. */
	getDelisted(): Array<string>;
	/** Replaces all delisted instruments. */
	setDelisted(instrumentIds: ReadonlyArray<string>): void;
	/** Creation time of the newest cycle that decided a candle, UTC epoch ms. */
	getLastDecisionTime(): number | null;
	getLatestCycle(): CycleRecord | null;
	/** Saves everything or, when it throws, nothing. Throws when the cycle already exists. */
	saveCycle(save: CycleSave): void;
	/** Oldest first. */
	getOrdersByStatus(statuses: ReadonlyArray<OrderStatus>): Array<OrderRecord>;
	/** Newest first. */
	getRecentOrders(limit: number): Array<OrderRecord>;
	/**
	 * Saves everything or, when it throws, nothing. `executedCounts` replaces all executed
	 * counts; leave it undefined to keep them.
	 */
	saveOrder(order: OrderRecord, executedCounts?: ExecutedCounts): void;
	appendEvent(event: AccountEvent): void;
	/**
	 * Appends an event about the decision on the candle that opened at `candleOpenTime`, UTC epoch
	 * ms. Does nothing when the newest decision with such events is the same and has one of this type.
	 */
	appendDecisionEvent(candleOpenTime: number, event: AccountEvent): void;
}

/** Types of the events that were appended for one decision. */
export interface DecisionEvents {
	candleOpenTime: number;
	types: ReadonlyArray<string>;
}

/** The record after an event of `type` is appended, or null when it already has one. */
export function addDecisionEvent(
	previous: DecisionEvents | null,
	candleOpenTime: number,
	type: string,
): DecisionEvents | null {
	const types = previous?.candleOpenTime === candleOpenTime ? previous.types : [];
	return types.includes(type) ? null : { candleOpenTime, types: [...types, type] };
}

const NO_KILL_SWITCH: KillSwitchState = { engaged: false, reason: null, changedAt: null };

/** Volatile store for backtests and tests. Its public fields are for inspection. */
export class MemoryAccountStore implements AccountStore {
	readonly events: Array<AccountEvent> = [];
	readonly cycles = new Map<string, CycleRecord>();
	readonly orders = new Map<string, OrderRecord>();
	#killSwitch = NO_KILL_SWITCH;
	#riskDay: RiskDay | null = null;
	#drawdown: DrawdownState | null = null;
	#lastPrices: LastPrices = {};
	#strategyState: StrategyStateRecord | null = null;
	#executedCounts: ExecutedCounts = {};
	#universe: UniverseRecord | null = null;
	#delisted: Array<string> = [];
	#decisionEvents: DecisionEvents | null = null;

	getKillSwitch(): KillSwitchState {
		return structuredClone(this.#killSwitch);
	}

	setKillSwitch(state: KillSwitchState, orders: ReadonlyArray<OrderRecord> = []): void {
		const saved = structuredClone({ state, orders });
		this.#killSwitch = saved.state;
		for (const order of saved.orders) {
			this.orders.set(order.clientOrderId, order);
		}
	}

	getRiskDay(): RiskDay | null {
		return structuredClone(this.#riskDay);
	}

	setRiskDay(day: RiskDay): void {
		this.#riskDay = structuredClone(day);
	}

	getDrawdown(): DrawdownState | null {
		return structuredClone(this.#drawdown);
	}

	setDrawdown(drawdown: DrawdownState | null): void {
		this.#drawdown = structuredClone(drawdown);
	}

	getLastPrices(): LastPrices {
		return structuredClone(this.#lastPrices);
	}

	setLastPrices(prices: LastPrices): void {
		this.#lastPrices = structuredClone(prices);
	}

	getStrategyState(): StrategyStateRecord | null {
		return structuredClone(this.#strategyState);
	}

	getExecutedCounts(): ExecutedCounts {
		return structuredClone(this.#executedCounts);
	}

	getUniverse(): UniverseRecord | null {
		return structuredClone(this.#universe);
	}

	getDelisted(): Array<string> {
		return [...this.#delisted];
	}

	setDelisted(instrumentIds: ReadonlyArray<string>): void {
		this.#delisted = [...instrumentIds];
	}

	getLastDecisionTime(): number | null {
		return (
			[...this.cycles.values()].findLast(({ candleOpenTime }) => candleOpenTime !== null)
				?.createdAt ?? null
		);
	}

	getLatestCycle(): CycleRecord | null {
		return structuredClone([...this.cycles.values()].at(-1) ?? null);
	}

	saveCycle(save: CycleSave): void {
		const { cycle, orders, strategyState, executedCounts, universe } = structuredClone(save);
		if (this.cycles.has(cycle.id)) {
			throw new Error(`Cycle ${cycle.id} already exists`);
		}
		this.cycles.set(cycle.id, cycle);
		for (const order of orders) {
			this.orders.set(order.clientOrderId, order);
		}
		if (strategyState !== undefined) {
			this.#strategyState = strategyState;
		}
		this.#executedCounts = executedCounts ?? this.#executedCounts;
		this.#universe = universe ?? this.#universe;
	}

	getOrdersByStatus(statuses: ReadonlyArray<OrderStatus>): Array<OrderRecord> {
		return structuredClone(
			[...this.orders.values()].filter((order) => statuses.includes(order.status)),
		);
	}

	getRecentOrders(limit: number): Array<OrderRecord> {
		return structuredClone([...this.orders.values()].toReversed().slice(0, limit));
	}

	saveOrder(order: OrderRecord, executedCounts?: ExecutedCounts): void {
		const saved = structuredClone({ order, executedCounts });
		this.orders.set(order.clientOrderId, saved.order);
		this.#executedCounts = saved.executedCounts ?? this.#executedCounts;
	}

	appendEvent(event: AccountEvent): void {
		this.events.push(structuredClone(event));
	}

	appendDecisionEvent(candleOpenTime: number, event: AccountEvent): void {
		const added = addDecisionEvent(this.#decisionEvents, candleOpenTime, event.type);
		if (added) {
			this.appendEvent(event);
			this.#decisionEvents = added;
		}
	}
}

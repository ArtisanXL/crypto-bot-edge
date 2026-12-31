import type { OrderSide } from "./exchange.ts";
import type { RiskDay } from "./risk.ts";
import type { JsonValue } from "./strategy.ts";

/**
 * - `planned`: waiting for the risk layer.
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
	createdAt: number;
	updatedAt: number;
}

export interface CycleRecord {
	id: string;
	kind: "rebalance" | "flatten";
	/** Open time of the candle that was decided on, or null for a flatten. */
	candleOpenTime: number | null;
	targets: Record<string, number>;
	createdAt: number;
}

export interface KillSwitchState {
	engaged: boolean;
	reason: string | null;
	changedAt: number | null;
}

export interface AccountEvent {
	time: number;
	type: string;
	data: Record<string, JsonValue>;
}

/** Durable state of one trading account. Every write must be durable once it returns. */
export interface AccountStore {
	getKillSwitch(): KillSwitchState;
	setKillSwitch(state: KillSwitchState): void;
	getRiskDay(): RiskDay | null;
	setRiskDay(day: RiskDay): void;
	getStrategyState(): JsonValue;
	hasCycle(id: string): boolean;
	getLatestCycle(): CycleRecord | null;
	/** Atomically saves the cycle, its orders and, unless undefined, the strategy state. */
	insertCycle(
		cycle: CycleRecord,
		orders: ReadonlyArray<OrderRecord>,
		strategyState: JsonValue | undefined,
	): void;
	/** Oldest first. */
	getOrdersByStatus(statuses: ReadonlyArray<OrderStatus>): Array<OrderRecord>;
	/** Newest first. */
	getRecentOrders(limit: number): Array<OrderRecord>;
	saveOrder(order: OrderRecord): void;
	appendEvent(event: AccountEvent): void;
}

const NO_KILL_SWITCH: KillSwitchState = { engaged: false, reason: null, changedAt: null };

/** Volatile store for backtests and tests. */
export class MemoryAccountStore implements AccountStore {
	readonly events: Array<AccountEvent> = [];
	readonly cycles = new Map<string, CycleRecord>();
	readonly orders = new Map<string, OrderRecord>();
	#killSwitch = NO_KILL_SWITCH;
	#riskDay: RiskDay | null = null;
	#strategyState: JsonValue = null;

	getKillSwitch(): KillSwitchState {
		return this.#killSwitch;
	}

	setKillSwitch(state: KillSwitchState): void {
		this.#killSwitch = state;
	}

	getRiskDay(): RiskDay | null {
		return this.#riskDay;
	}

	setRiskDay(day: RiskDay): void {
		this.#riskDay = day;
	}

	getStrategyState(): JsonValue {
		return this.#strategyState;
	}

	hasCycle(id: string): boolean {
		return this.cycles.has(id);
	}

	getLatestCycle(): CycleRecord | null {
		return [...this.cycles.values()].at(-1) ?? null;
	}

	insertCycle(
		cycle: CycleRecord,
		orders: ReadonlyArray<OrderRecord>,
		strategyState: JsonValue | undefined,
	): void {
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
	}

	getOrdersByStatus(statuses: ReadonlyArray<OrderStatus>): Array<OrderRecord> {
		return [...this.orders.values()].filter((order) => statuses.includes(order.status));
	}

	getRecentOrders(limit: number): Array<OrderRecord> {
		return [...this.orders.values()].toReversed().slice(0, limit);
	}

	saveOrder(order: OrderRecord): void {
		this.orders.set(order.clientOrderId, order);
	}

	appendEvent(event: AccountEvent): void {
		this.events.push(event);
	}
}

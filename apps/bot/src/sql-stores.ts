import type {
	AccountEvent,
	AccountStore,
	CycleRecord,
	CycleSave,
	DecisionEvents,
	DrawdownState,
	ExecutedCounts,
	KillSwitchState,
	LastPrices,
	OrderRecord,
	OrderStatus,
	RiskDay,
	StrategyStateRecord,
	UniverseRecord,
} from "@crypto-bot-edge/core";
import { addDecisionEvent } from "@crypto-bot-edge/core";
import type { PaperLedger, PaperOrder, PaperStore } from "@crypto-bot-edge/exchanges";
import type { TickRecord } from "./tick-records.ts";

/** Add new statements at the end. Never edit an applied one. */
const MIGRATIONS = [
	`CREATE TABLE cycles (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, body TEXT NOT NULL);
	CREATE TABLE orders (seq INTEGER PRIMARY KEY, client_order_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, body TEXT NOT NULL);
	CREATE INDEX orders_by_status ON orders (status);
	CREATE TABLE events (seq INTEGER PRIMARY KEY, time INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
	CREATE TABLE paper_orders (client_order_id TEXT PRIMARY KEY, body TEXT NOT NULL);`,
	"CREATE TABLE ticks (seq INTEGER PRIMARY KEY, body TEXT NOT NULL);",
];

/** Also read by earlier releases, which need its `time` and `error`. */
const LAST_TICK_KEY = "last-tick";
/** The first release kept unbound state under `strategy-state`, which a rollback still reads. */
const STRATEGY_STATE_KEY = "bound-strategy-state";

export function migrate(storage: DurableObjectStorage): void {
	storage.transactionSync(() => {
		const applied = storage.kv.get<number>("schema-version") ?? 0;
		for (const migration of MIGRATIONS.slice(applied)) {
			storage.sql.exec(migration);
		}
		storage.kv.put("schema-version", Math.max(applied, MIGRATIONS.length));
	});
}

function parseBody<T>(row: { body: string }): T {
	return JSON.parse(row.body) as T;
}

export class SqlAccountStore implements AccountStore {
	readonly #storage: DurableObjectStorage;
	readonly #onEvent: (event: AccountEvent) => void;

	constructor(storage: DurableObjectStorage, onEvent: (event: AccountEvent) => void) {
		this.#storage = storage;
		this.#onEvent = onEvent;
	}

	getKillSwitch(): KillSwitchState {
		return (
			this.#storage.kv.get<KillSwitchState>("kill-switch") ?? {
				engaged: false,
				reason: null,
				changedAt: null,
			}
		);
	}

	setKillSwitch(state: KillSwitchState, orders: ReadonlyArray<OrderRecord> = []): void {
		this.#storage.transactionSync(() => {
			this.#storage.kv.put("kill-switch", state);
			for (const order of orders) {
				this.saveOrder(order);
			}
		});
	}

	getRiskDay(): RiskDay | null {
		return this.#storage.kv.get<RiskDay>("risk-day") ?? null;
	}

	setRiskDay(day: RiskDay): void {
		this.#storage.kv.put("risk-day", day);
	}

	getDrawdown(): DrawdownState | null {
		return this.#storage.kv.get<DrawdownState>("drawdown") ?? null;
	}

	setDrawdown(drawdown: DrawdownState | null): void {
		if (drawdown) {
			this.#storage.kv.put("drawdown", drawdown);
		} else {
			this.#storage.kv.delete("drawdown");
		}
	}

	getLastPrices(): LastPrices {
		return this.#storage.kv.get<LastPrices>("last-prices") ?? {};
	}

	setLastPrices(prices: LastPrices): void {
		this.#storage.kv.put("last-prices", prices);
	}

	getStrategyState(): StrategyStateRecord | null {
		return this.#storage.kv.get<StrategyStateRecord>(STRATEGY_STATE_KEY) ?? null;
	}

	getExecutedCounts(): ExecutedCounts {
		return this.#storage.kv.get<ExecutedCounts>("executed-counts") ?? {};
	}

	getUniverse(): UniverseRecord | null {
		return this.#storage.kv.get<UniverseRecord>("universe") ?? null;
	}

	getDelisted(): Array<string> {
		return this.#storage.kv.get<Array<string>>("delisted-instruments") ?? [];
	}

	setDelisted(instrumentIds: ReadonlyArray<string>): void {
		this.#storage.kv.put("delisted-instruments", [...instrumentIds]);
	}

	getLastDecisionTime(): number | null {
		const [row] = this.#storage.sql
			.exec<{ createdAt: number }>(
				`SELECT json_extract(body, '$.createdAt') AS createdAt FROM cycles
				WHERE json_extract(body, '$.candleOpenTime') IS NOT NULL ORDER BY seq DESC LIMIT 1`,
			)
			.toArray();
		return row?.createdAt ?? null;
	}

	getLatestCycle(): CycleRecord | null {
		const [row] = this.#storage.sql
			.exec<{ body: string }>("SELECT body FROM cycles ORDER BY seq DESC LIMIT 1")
			.toArray();
		return row ? parseBody<CycleRecord>(row) : null;
	}

	saveCycle({ cycle, orders, strategyState, executedCounts, universe }: CycleSave): void {
		this.#storage.transactionSync(() => {
			this.#storage.sql.exec(
				"INSERT INTO cycles (id, body) VALUES (?, ?)",
				cycle.id,
				JSON.stringify(cycle),
			);
			for (const order of orders) {
				this.saveOrder(order);
			}
			if (universe !== undefined) {
				this.#storage.kv.put("universe", universe);
			}
			if (strategyState !== undefined) {
				this.#storage.kv.put(STRATEGY_STATE_KEY, strategyState);
			}
			if (executedCounts !== undefined) {
				this.#storage.kv.put("executed-counts", executedCounts);
			}
		});
	}

	getOrdersByStatus(statuses: ReadonlyArray<OrderStatus>): Array<OrderRecord> {
		return this.#storage.sql
			.exec<{ body: string }>(
				"SELECT body FROM orders WHERE status IN (SELECT value FROM json_each(?)) ORDER BY seq",
				JSON.stringify(statuses),
			)
			.toArray()
			.map((row) => parseBody<OrderRecord>(row));
	}

	getRecentOrders(limit: number): Array<OrderRecord> {
		return this.#storage.sql
			.exec<{ body: string }>("SELECT body FROM orders ORDER BY seq DESC LIMIT ?", limit)
			.toArray()
			.map((row) => parseBody<OrderRecord>(row));
	}

	saveOrder(order: OrderRecord, executedCounts?: ExecutedCounts): void {
		this.#storage.transactionSync(() => {
			this.#storage.sql.exec(
				`INSERT INTO orders (client_order_id, status, body) VALUES (?, ?, ?)
				ON CONFLICT (client_order_id) DO UPDATE SET status = excluded.status, body = excluded.body`,
				order.clientOrderId,
				order.status,
				JSON.stringify(order),
			);
			if (executedCounts !== undefined) {
				this.#storage.kv.put("executed-counts", executedCounts);
			}
		});
	}

	appendEvent(event: AccountEvent): void {
		this.#storage.sql.exec(
			"INSERT INTO events (time, type, data) VALUES (?, ?, ?)",
			event.time,
			event.type,
			JSON.stringify(event.data),
		);
		this.#onEvent(event);
	}

	appendDecisionEvent(candleOpenTime: number, event: AccountEvent): void {
		this.#storage.transactionSync(() => {
			const previous = this.#storage.kv.get<DecisionEvents>("decision-events") ?? null;
			const added = addDecisionEvent(previous, candleOpenTime, event.type);
			if (added) {
				this.#storage.kv.put("decision-events", added);
				this.appendEvent(event);
			}
		});
	}
}

export class SqlTickStore {
	readonly #storage: DurableObjectStorage;

	constructor(storage: DurableObjectStorage) {
		this.#storage = storage;
	}

	save(tick: TickRecord): void {
		this.#storage.transactionSync(() => {
			this.#storage.kv.put(LAST_TICK_KEY, tick);
			this.#storage.sql.exec("INSERT INTO ticks (body) VALUES (?)", JSON.stringify(tick));
		});
	}

	getLast(): TickRecord | null {
		return this.#storage.kv.get<TickRecord>(LAST_TICK_KEY) ?? null;
	}

	/** Newest first. */
	getRecent(limit: number): Array<TickRecord> {
		return this.#storage.sql
			.exec<{ body: string }>("SELECT body FROM ticks ORDER BY seq DESC LIMIT ?", limit)
			.toArray()
			.map((row) => parseBody<TickRecord>(row));
	}
}

export class SqlPaperStore implements PaperStore {
	readonly #storage: DurableObjectStorage;

	constructor(storage: DurableObjectStorage) {
		this.#storage = storage;
	}

	getLedger(): PaperLedger | null {
		return this.#storage.kv.get<PaperLedger>("paper-ledger") ?? null;
	}

	getOrder(clientOrderId: string): PaperOrder | null {
		const [row] = this.#storage.sql
			.exec<{ body: string }>(
				"SELECT body FROM paper_orders WHERE client_order_id = ?",
				clientOrderId,
			)
			.toArray();
		return row ? parseBody<PaperOrder>(row) : null;
	}

	commit(order: PaperOrder, ledger: PaperLedger): void {
		this.#storage.transactionSync(() => {
			this.#storage.sql.exec(
				"INSERT INTO paper_orders (client_order_id, body) VALUES (?, ?)",
				order.clientOrderId,
				JSON.stringify(order),
			);
			this.#storage.kv.put("paper-ledger", ledger);
		});
	}
}

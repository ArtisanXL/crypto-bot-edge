import type { MarketData } from "@crypto-bot-edge/core";
import { Decimal, lastClosedOpenTime } from "@crypto-bot-edge/core";
import { describeAccountStore } from "@crypto-bot-edge/core/testing";
import { PaperExchange } from "@crypto-bot-edge/exchanges";
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { SqlAccountStore, SqlPaperStore } from "../src/sql-stores.ts";

const ACCOUNT = exports.TradingAccount.getByName("paper-demo");

async function accessStorage<T>(task: (storage: DurableObjectStorage) => T): Promise<T> {
	await evictDurableObject(ACCOUNT);
	return runInDurableObject(ACCOUNT, (_instance, state) => task(state.storage));
}

async function accessStore<T>(task: (store: SqlAccountStore) => T): Promise<T> {
	return accessStorage((storage) => task(new SqlAccountStore(storage, () => {})));
}

async function clearStorage(): Promise<void> {
	await runInDurableObject(ACCOUNT, async (_instance, state) => state.storage.deleteAll());
}

describeAccountStore("Durable Object", async () => {
	await clearStorage();
	return {
		access: accessStore,
		readEvents: async () =>
			accessStorage((storage) =>
				storage.sql
					.exec<{ time: number; type: string; data: string }>(
						"SELECT time, type, data FROM events ORDER BY seq",
					)
					.toArray()
					.map(({ time, type, data }) => ({ time, type, data: JSON.parse(data) })),
			),
	};
});

it("loads data written by the first release and reads what it lacks as empty", async () => {
	await clearStorage();
	const riskDay = {
		day: "2026-01-02",
		startEquity: "10000",
		lastEquity: "9990",
		lossLimitHit: false,
	};
	const cycle =
		'{"id":"fixed-weight@1:1767225600000","kind":"rebalance","candleOpenTime":1767225600000,"targets":{"BTC-USDT":0.15},"createdAt":1767312300000}';
	const order =
		'{"clientOrderId":"a","cycleId":"fixed-weight@1:1767225600000","instrumentId":"BTC-USDT","side":"buy","quantity":"0.015","reduceOnly":false,"status":"planned","reason":null,"filledQuantity":"0","averagePrice":null,"fee":"0","createdAt":1767312300000,"updatedAt":1767312300000}';
	await runInDurableObject(ACCOUNT, (_instance, { storage }) => {
		storage.sql.exec(
			`CREATE TABLE cycles (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, body TEXT NOT NULL);
			CREATE TABLE orders (seq INTEGER PRIMARY KEY, client_order_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, body TEXT NOT NULL);
			CREATE INDEX orders_by_status ON orders (status);
			CREATE TABLE events (seq INTEGER PRIMARY KEY, time INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
			CREATE TABLE paper_orders (client_order_id TEXT PRIMARY KEY, body TEXT NOT NULL);`,
		);
		storage.kv.put("schema-version", 1);
		storage.sql.exec(
			"INSERT INTO cycles (id, body) VALUES (?, ?)",
			"fixed-weight@1:1767225600000",
			cycle,
		);
		storage.sql.exec(
			"INSERT INTO orders (client_order_id, status, body) VALUES ('a', 'planned', ?)",
			order,
		);
		storage.kv.put("risk-day", riskDay);
		storage.kv.put("strategy-state", { closes: [1, 2] });
	});
	await accessStore((store) => {
		expect(store.getLastDecisionTime()).toBe(1_767_312_300_000);
		expect(store.getLatestCycle()).toEqual(JSON.parse(cycle));
		expect(store.getOrdersByStatus(["planned"])).toEqual([JSON.parse(order)]);
		expect(store.getRiskDay()).toEqual(riskDay);
		expect(store.getLastPrices()).toEqual({});
		expect(store.getStrategyState()).toBeNull();
		expect(store.getExecutedCounts()).toEqual({});
		expect(store.getKillSwitch()).toEqual({ engaged: false, reason: null, changedAt: null });
	});
});

it("leaves the strategy state and cycle ids of the first release readable for a rollback", async () => {
	await clearStorage();
	await accessStorage((storage) => {
		storage.kv.put("strategy-state", { closes: [1, 2] });
	});
	await runInDurableObject(ACCOUNT, async (instance) => instance.ensureRunning());
	await runDurableObjectAlarm(ACCOUNT);
	await accessStorage((storage) => {
		const [cycle] = storage.sql.exec<{ id: string }>("SELECT id FROM cycles").toArray();
		expect(cycle?.id).toMatch(/^fixed-weight@1:\d+$/u);
		expect(storage.kv.get("strategy-state")).toEqual({ closes: [1, 2] });
		expect(new SqlAccountStore(storage, () => {}).getStrategyState()).toMatchObject({
			strategyId: "fixed-weight",
			version: "1",
			state: null,
		});
	});
});

it("does not decide a candle again that another version decided before the deploy", async () => {
	await clearStorage();
	await accessStorage((storage) => {
		const createdAt = Date.now();
		const candleOpenTime = lastClosedOpenTime(createdAt, "1d");
		const cycle = { id: `fixed-weight@0:${candleOpenTime}`, kind: "rebalance", targets: {} };
		storage.sql.exec(
			"INSERT INTO cycles (id, body) VALUES (?, ?)",
			cycle.id,
			JSON.stringify({ ...cycle, candleOpenTime, createdAt }),
		);
	});
	await runInDurableObject(ACCOUNT, async (instance) => instance.ensureRunning());
	await runDurableObjectAlarm(ACCOUNT);
	await accessStorage((storage) => {
		expect(storage.kv.get("last-tick")).toMatchObject({ error: null });
		expect(storage.sql.exec("SELECT id FROM cycles").toArray()).toHaveLength(1);
	});
});

it("values a position without a quote at its last price after an eviction", async () => {
	await clearStorage();
	await accessStorage((storage) => {
		storage.kv.put("paper-ledger", { cash: "8500", positions: { "BTC-USDT": "0.03" } });
		new SqlAccountStore(storage, () => {}).setLastPrices({
			"BTC-USDT": { price: "50000", timestamp: 1_767_312_300_000 },
		});
	});
	const marketData: MarketData = {
		getInstruments: async () => [],
		getCandles: async () => [],
		getQuotes: async () => [],
	};
	const { equity } = await accessStorage(async (storage) =>
		new PaperExchange({
			marketData,
			store: new SqlPaperStore(storage),
			lastPrices: new SqlAccountStore(storage, () => {}),
			initialCash: new Decimal(10_000),
			feeRate: new Decimal(0),
			slippageRate: new Decimal(0),
		}).getSnapshot(),
	);
	expect(equity.toString()).toBe("10000");
});

it("expires a waiting flatten order after an eviction when the kill switch is released", async () => {
	await clearStorage();
	const waiting = {
		clientOrderId: "a",
		cycleId: "flatten:1767312300000",
		instrumentId: "BTC-USDT",
		side: "sell",
		quantity: "0.03",
		reduceOnly: true,
		status: "planned",
		reason: "OrderNotSentError: No fresh market data for BTC-USDT",
		filledQuantity: "0",
		averagePrice: null,
		fee: "0",
		createdAt: 1_767_312_300_000,
		updatedAt: 1_767_312_300_000,
	} as const;
	await accessStorage((storage) => {
		storage.kv.put("paper-ledger", { cash: "8500", positions: { "BTC-USDT": "0.03" } });
		new SqlAccountStore(storage, () => {}).setKillSwitch(
			{ engaged: true, reason: "api", changedAt: waiting.createdAt },
			[waiting],
		);
	});
	await evictDurableObject(ACCOUNT);
	await runInDurableObject(ACCOUNT, async (instance) => instance.releaseKillSwitch("api"));
	await accessStorage((storage) => {
		const store = new SqlAccountStore(storage, () => {});
		expect(store.getKillSwitch().engaged).toBe(false);
		expect(store.getRecentOrders(1)).toMatchObject([
			{ clientOrderId: "a", status: "expired", reason: "kill-switch-released" },
		]);
	});
});

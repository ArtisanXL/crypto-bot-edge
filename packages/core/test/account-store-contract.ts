import { describe, expect, it } from "vite-plus/test";
import type {
	AccountEvent,
	AccountStore,
	CycleRecord,
	CycleSave,
	DrawdownState,
	JsonValue,
	OrderRecord,
	StrategyStateRecord,
	UniverseRecord,
} from "../src/index.ts";

export interface AccountStoreHarness {
	/** Runs a task on the account's store. A durable store restarts before every task. */
	access: <T>(task: (store: AccountStore) => T) => Promise<T>;
	/** Every appended event, oldest first. */
	readEvents: () => Promise<Array<AccountEvent>>;
}

const CREATED_AT = Date.UTC(2026, 0, 2, 0, 5);

const UNIVERSE: UniverseRecord = {
	monthStart: Date.UTC(2026, 0, 1),
	instrumentIds: ["BTC-USDT"],
	candidateCount: 40,
};

function createCycle(id: string): CycleRecord {
	return {
		id,
		kind: "rebalance",
		candleOpenTime: Date.UTC(2026, 0, 1),
		targets: { "BTC-USDT": 0.15 },
		createdAt: CREATED_AT,
	};
}

function createOrder(clientOrderId: string, changes: Partial<OrderRecord> = {}): OrderRecord {
	return {
		clientOrderId,
		cycleId: "first",
		instrumentId: "BTC-USDT",
		side: "buy",
		quantity: "0.015",
		reduceOnly: false,
		status: "planned",
		reason: null,
		filledQuantity: "0",
		averagePrice: null,
		fee: "0",
		createdAt: CREATED_AT,
		updatedAt: CREATED_AT,
		...changes,
	};
}

function createState(state: JsonValue): StrategyStateRecord {
	return {
		strategyId: "test",
		version: "1",
		parameterHash: "abc",
		lastCandleTimes: { "BTC-USDT": Date.UTC(2026, 0, 1) },
		state,
	};
}

/** The behavior every account store must have. `open` returns an account without any data. */
export function describeAccountStore(name: string, open: () => Promise<AccountStoreHarness>): void {
	describe(`${name} account store contract`, () => {
		it("reads as empty before anything is saved", async () => {
			const { access, readEvents } = await open();
			await access((store) => {
				expect(store.getKillSwitch()).toEqual({ engaged: false, reason: null, changedAt: null });
				expect(store.getRiskDay()).toBeNull();
				expect(store.getDrawdown()).toBeNull();
				expect(store.getLastPrices()).toEqual({});
				expect(store.getStrategyState()).toBeNull();
				expect(store.getExecutedCounts()).toEqual({});
				expect(store.getUniverse()).toBeNull();
				expect(store.getDelisted()).toEqual([]);
				expect(store.getLastDecisionTime()).toBeNull();
				expect(store.getLatestCycle()).toBeNull();
				expect(store.getOrdersByStatus(["planned"])).toEqual([]);
				expect(store.getRecentOrders(10)).toEqual([]);
			});
			expect(await readEvents()).toEqual([]);
		});

		it("keeps the kill switch, the risk day and events", async () => {
			const { access, readEvents } = await open();
			const killSwitch = {
				engaged: true,
				reason: "test",
				changedAt: CREATED_AT,
				flatten: { requestedAt: CREATED_AT },
			};
			const riskDay = {
				day: "2026-01-02",
				startEquity: "10000",
				lastEquity: "9600",
				lossLimitHit: true,
			};
			const events = [
				{ time: CREATED_AT, type: "first", data: { value: "1" } },
				{ time: CREATED_AT, type: "second", data: { nested: [null, true] } },
			];
			await access((store) => {
				store.setKillSwitch(killSwitch);
				store.setRiskDay(riskDay);
				for (const event of events) {
					store.appendEvent(event);
				}
			});
			await access((store) => {
				expect(store.getKillSwitch()).toEqual(killSwitch);
				expect(store.getRiskDay()).toEqual(riskDay);
			});
			expect(await readEvents()).toEqual(events);
		});

		it("appends an event of each type once per decision", async () => {
			const { access, readEvents } = await open();
			const candleOpenTime = Date.UTC(2026, 0, 1);
			const event = { time: CREATED_AT, type: "postponed", data: { attempt: 1 } };
			const repeated = { time: CREATED_AT + 1, type: "postponed", data: { attempt: 2 } };
			const other = { time: CREATED_AT + 1, type: "failed", data: {} };
			await access((store) => {
				store.appendDecisionEvent(candleOpenTime, event);
			});
			await access((store) => {
				store.appendDecisionEvent(candleOpenTime, repeated);
				store.appendDecisionEvent(candleOpenTime, other);
			});
			await access((store) => {
				store.appendDecisionEvent(candleOpenTime, repeated);
				store.appendDecisionEvent(candleOpenTime + 1, repeated);
			});
			expect(await readEvents()).toEqual([event, other, repeated]);
		});

		it("saves the kill switch with the orders it changes, or nothing when one of them fails", async () => {
			const { access } = await open();
			const engaged = { engaged: true, reason: "test", changedAt: CREATED_AT };
			const released = { engaged: false, reason: "test", changedAt: CREATED_AT + 1 };
			const expired = createOrder("a", { status: "expired", reason: "kill-switch-released" });
			await access((store) => {
				store.saveCycle({
					cycle: createCycle("first"),
					orders: [createOrder("a"), createOrder("b")],
				});
				store.setKillSwitch(engaged);
			});
			await access((store) => {
				const invalid = createOrder("b");
				Object.assign(invalid, {
					toJSON: () => {
						throw new Error("invalid order");
					},
				});
				expect(() => {
					store.setKillSwitch(released, [expired, invalid]);
				}).toThrow();
			});
			await access((store) => {
				expect(store.getKillSwitch()).toEqual(engaged);
				expect(store.getOrdersByStatus(["planned"])).toHaveLength(2);
				store.setKillSwitch(released, [expired]);
			});
			await access((store) => {
				expect(store.getKillSwitch()).toEqual(released);
				expect(store.getRecentOrders(2)).toEqual([createOrder("b"), expired]);
			});
		});

		it("keeps the drawdown when other risk state changes, until it is cleared", async () => {
			const { access } = await open();
			const drawdown: DrawdownState = {
				peakEquity: "10000.5",
				lastEquity: "8000",
				lastFullyPriced: false,
				limitHit: true,
				quotedPrices: { "BTC-USDT": ["50000", "50000.5"] },
			};
			await access((store) => {
				store.setDrawdown(drawdown);
			});
			await access((store) => {
				store.setKillSwitch({ engaged: true, reason: "test", changedAt: CREATED_AT });
				store.setRiskDay({
					day: "2026-01-02",
					startEquity: "8000",
					lastEquity: "8000",
					lossLimitHit: false,
				});
			});
			await access((store) => {
				expect(store.getDrawdown()).toEqual(drawdown);
				store.setDrawdown(null);
			});
			await access((store) => {
				expect(store.getDrawdown()).toBeNull();
				expect(store.getKillSwitch().engaged).toBe(true);
			});
		});

		it("replaces last prices as a whole and keeps them when the risk day changes", async () => {
			const { access } = await open();
			const bitcoin = { price: "50000.5", timestamp: CREATED_AT };
			const ether = { price: "2500", timestamp: CREATED_AT + 1 };
			await access((store) => {
				store.setLastPrices({ "BTC-USDT": bitcoin, "SOL-USDT": bitcoin });
				store.setLastPrices({ "BTC-USDT": bitcoin, "ETH-USDT": ether });
			});
			await access((store) => {
				store.setRiskDay({
					day: "2026-01-02",
					startEquity: "10000",
					lastEquity: "10000",
					lossLimitHit: false,
				});
			});
			await access((store) => {
				expect(store.getLastPrices()).toEqual({ "BTC-USDT": bitcoin, "ETH-USDT": ether });
			});
		});

		it("saves a cycle with its orders and strategy state", async () => {
			const { access } = await open();
			const cycle = { ...createCycle("first"), dust: ["ETH-USDT"] };
			const orders = [createOrder("a"), createOrder("b")];
			await access((store) => {
				store.saveCycle({ cycle, orders, strategyState: createState({ closes: [1, 2] }) });
			});
			await access((store) => {
				expect(store.getLastDecisionTime()).toBe(CREATED_AT);
				expect(store.getLatestCycle()).toEqual(cycle);
				expect(store.getOrdersByStatus(["planned"])).toEqual(orders);
				expect(store.getStrategyState()).toEqual(createState({ closes: [1, 2] }));
			});
		});

		it("remembers the last decision after a cycle without a candle", async () => {
			const { access } = await open();
			await access((store) => {
				store.saveCycle({ cycle: createCycle("first"), orders: [] });
				store.saveCycle({
					cycle: { ...createCycle("second"), createdAt: CREATED_AT + 1 },
					orders: [],
				});
				store.saveCycle({
					cycle: {
						...createCycle("third"),
						kind: "flatten",
						candleOpenTime: null,
						createdAt: CREATED_AT + 2,
					},
					orders: [],
				});
			});
			await access((store) => {
				expect(store.getLastDecisionTime()).toBe(CREATED_AT + 1);
			});
		});

		it("keeps the strategy state when a cycle has none, and replaces it with null", async () => {
			const { access } = await open();
			await access((store) => {
				store.saveCycle({
					cycle: createCycle("first"),
					orders: [],
					strategyState: createState("kept"),
				});
				store.saveCycle({ cycle: createCycle("second"), orders: [] });
			});
			await access((store) => {
				expect(store.getLatestCycle()?.id).toBe("second");
				expect(store.getStrategyState()).toEqual(createState("kept"));
				store.saveCycle({
					cycle: createCycle("third"),
					orders: [],
					strategyState: createState(null),
				});
			});
			await access((store) => {
				expect(store.getStrategyState()).toEqual(createState(null));
			});
		});

		it("replaces executed counts with a cycle or an order, and keeps them otherwise", async () => {
			const { access } = await open();
			await access((store) => {
				store.saveCycle({
					cycle: createCycle("first"),
					orders: [createOrder("a", { executedCount: 5 })],
					executedCounts: { "BTC-USDT": 6, "ETH-USDT": null },
				});
				store.saveCycle({ cycle: createCycle("second"), orders: [] });
				store.saveOrder(createOrder("a", { status: "open", executedCount: 5 }));
			});
			await access((store) => {
				expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 6, "ETH-USDT": null });
				store.saveOrder(createOrder("a", { status: "filled" }), { "BTC-USDT": 5 });
			});
			await access((store) => {
				expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 5 });
				expect(store.getRecentOrders(1)).toEqual([createOrder("a", { status: "filled" })]);
			});
		});

		it("saves neither the order nor the executed counts when one of them fails", async () => {
			const { access } = await open();
			await access((store) => {
				store.saveCycle({
					cycle: createCycle("first"),
					orders: [createOrder("a")],
					executedCounts: { "BTC-USDT": 6 },
				});
			});
			await access((store) => {
				const invalid = { "BTC-USDT": 5 };
				Object.assign(invalid, { "ETH-USDT": () => null });
				expect(() => {
					store.saveOrder(createOrder("a", { status: "filled" }), invalid);
				}).toThrow();
			});
			await access((store) => {
				expect(store.getOrdersByStatus(["planned"])).toEqual([createOrder("a")]);
				expect(store.getExecutedCounts()).toEqual({ "BTC-USDT": 6 });
			});
		});

		it("keeps the universe with its cycle, and delisted instruments until they are replaced", async () => {
			const { access } = await open();
			await access((store) => {
				store.saveCycle({ cycle: createCycle("first"), orders: [], universe: UNIVERSE });
				store.saveCycle({ cycle: createCycle("second"), orders: [] });
				store.setDelisted(["ETH-USDT"]);
			});
			await access((store) => {
				expect(store.getUniverse()).toEqual(UNIVERSE);
				expect(store.getDelisted()).toEqual(["ETH-USDT"]);
				store.setDelisted(["ETH-USDT", "SOL-USDT"]);
			});
			await access((store) => {
				expect(store.getDelisted()).toEqual(["ETH-USDT", "SOL-USDT"]);
			});
		});

		it("updates orders in place and lists them by age and status", async () => {
			const { access } = await open();
			const filled = createOrder("a", { status: "filled", filledQuantity: "0.015", fee: "1.5" });
			const expired = createOrder("b", { status: "expired", reason: "superseded" });
			const added = createOrder("c", { cycleId: "second" });
			await access((store) => {
				store.saveCycle({
					cycle: createCycle("first"),
					orders: [createOrder("a"), createOrder("b")],
				});
				store.saveOrder(filled);
				store.saveCycle({ cycle: createCycle("second"), orders: [expired, added] });
			});
			await access((store) => {
				expect(store.getOrdersByStatus(["planned"])).toEqual([added]);
				expect(store.getOrdersByStatus(["expired", "filled"])).toEqual([filled, expired]);
				expect(store.getOrdersByStatus([])).toEqual([]);
				expect(store.getRecentOrders(2)).toEqual([added, expired]);
			});
		});

		it.each<{ failure: string; id: string; strategyState: unknown }>([
			{ failure: "the cycle already exists", id: "first", strategyState: createState("changed") },
			{
				failure: "the strategy state cannot be stored",
				id: "second",
				strategyState: { state: () => null },
			},
		])("changes nothing when $failure", async ({ id, strategyState }) => {
			const { access } = await open();
			const cycle = createCycle("first");
			const order = createOrder("a");
			await access((store) => {
				store.saveCycle({
					cycle,
					orders: [order],
					strategyState: createState("kept"),
					executedCounts: { A: 1 },
					universe: UNIVERSE,
				});
			});
			await access((store) => {
				const save: CycleSave = {
					cycle: { ...createCycle(id), targets: {} },
					orders: [createOrder("a", { status: "expired" }), createOrder("b")],
					executedCounts: { A: 2 },
					universe: { ...UNIVERSE, instrumentIds: ["ETH-USDT"] },
				};
				expect(() => {
					store.saveCycle(Object.assign(save, { strategyState }));
				}).toThrow();
			});
			await access((store) => {
				expect(store.getLatestCycle()).toEqual(cycle);
				expect(store.getRecentOrders(10)).toEqual([order]);
				expect(store.getStrategyState()).toEqual(createState("kept"));
				expect(store.getExecutedCounts()).toEqual({ A: 1 });
				expect(store.getUniverse()).toEqual(UNIVERSE);
			});
		});

		it("does not share saved or loaded values with the caller", async () => {
			const { access } = await open();
			await access((store) => {
				const saved = { cycle: createCycle("first"), orders: [createOrder("a")] };
				const savedState = createState([1]);
				const savedCounts = { A: 1 };
				store.saveCycle({ ...saved, strategyState: savedState, executedCounts: savedCounts });
				savedCounts.A = 2;
				saved.cycle.targets["BTC-USDT"] = 1;
				Object.assign(saved.orders[0] ?? {}, { status: "filled" });
				savedState.version = "2";
				Object.assign(store.getLatestCycle()?.targets ?? {}, { "BTC-USDT": 1 });
				Object.assign(store.getRecentOrders(1)[0] ?? {}, { status: "filled" });
				Object.assign(store.getStrategyState()?.lastCandleTimes ?? {}, { A: 9 });
				Object.assign(store.getExecutedCounts(), { A: 3 });
			});
			await access((store) => {
				expect(store.getLatestCycle()).toEqual(createCycle("first"));
				expect(store.getOrdersByStatus(["planned"])).toEqual([createOrder("a")]);
				expect(store.getStrategyState()).toEqual(createState([1]));
				expect(store.getExecutedCounts()).toEqual({ A: 1 });
			});
		});
	});
}

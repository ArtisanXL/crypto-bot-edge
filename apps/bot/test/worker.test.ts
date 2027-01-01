import {
	createExecutionContext,
	createScheduledController,
	evictDurableObject,
	runInDurableObject,
	runDurableObjectAlarm,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { PaperExchange, SyntheticMarketData } from "@crypto-bot-edge/exchanges";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { OrderReport } from "@crypto-bot-edge/core";
import { Decimal } from "@crypto-bot-edge/core";
import worker from "../src/index.ts";
import type { TradingAccountStatus } from "../src/trading-account.ts";

const BASE_URL = "https://bot.example/accounts";

async function call(method: string, path: string, token = env.API_TOKEN): Promise<Response> {
	return exports.default.fetch(`${BASE_URL}${path}`, {
		method,
		headers: { authorization: `Bearer ${token}` },
	});
}

async function callAccount(method: string, action: string): Promise<TradingAccountStatus> {
	const response = await call(method, `/paper-demo/${action}`);
	expect(response.status).toBe(200);
	return response.json();
}

describe("authentication", () => {
	it("refuses requests without the right token, on every path", async () => {
		const responses = await Promise.all([
			exports.default.fetch(BASE_URL),
			call("GET", "", "wrong"),
			call("GET", "/missing/status", ""),
			call("POST", "/paper-demo/flatten", `${env.API_TOKEN}x`),
		]);
		expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401]);
	});

	it("refuses every request when the configured token is too short", async () => {
		const request = new Request<unknown, IncomingRequestCfProperties>(BASE_URL, {
			headers: { authorization: "Bearer short" },
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, { ...env, API_TOKEN: "short" }, ctx);
		expect(response.status).toBe(401);
	});

	it("answers 404 for unknown accounts, actions and methods", async () => {
		const responses = await Promise.all([
			call("GET", "/missing/status"),
			call("GET", "/paper-demo/missing"),
			call("GET", "/paper-demo/flatten"),
		]);
		expect(responses.map((response) => response.status)).toEqual([404, 404, 404]);
	});
});

const getAccount = () => exports.TradingAccount.getByName("paper-demo");

async function resetAccount(): Promise<void> {
	await runInDurableObject(getAccount(), async (_instance, { storage }) => {
		await storage.deleteAll();
	});
	await evictDurableObject(getAccount());
}

async function startTick(): Promise<void> {
	await runInDurableObject(getAccount(), async (instance) => instance.ensureRunning());
}

async function waitForFlatten(): Promise<void> {
	await vi.waitFor(async () => {
		expect((await callAccount("GET", "status")).killSwitch.flatten).toBeUndefined();
	}, 4000);
}

describe("trading account", () => {
	it("trades on the alarm, survives eviction and obeys the kill switch", async () => {
		const account = exports.TradingAccount.getByName("paper-demo");
		const ctx = createExecutionContext();
		await worker.scheduled(createScheduledController(), env, ctx);
		await waitOnExecutionContext(ctx);
		await runDurableObjectAlarm(account);

		const traded = await callAccount("GET", "status");
		expect(traded.lastTick?.error).toBeNull();
		expect(traded.nextTickAt).toBeGreaterThan(Date.now());
		expect(traded.recentOrders.map((order) => order.status)).toEqual([
			"filled",
			"filled",
			"filled",
		]);
		expect(Object.keys(traded.positions)).toHaveLength(3);

		await evictDurableObject(account);
		await runDurableObjectAlarm(account);
		const recovered = await callAccount("GET", "status");
		expect(recovered.positions).toEqual(traded.positions);
		expect(recovered.latestCycle).toEqual(traded.latestCycle);
		expect(recovered.recentOrders).toEqual(traded.recentOrders);

		expect((await callAccount("POST", "flatten")).killSwitch.engaged).toBe(true);
		await waitForFlatten();
		const flat = await callAccount("GET", "status");
		expect(flat.positions).toEqual({});
		expect(flat.nextTickAt).toBe(recovered.nextTickAt);

		await evictDurableObject(account);
		expect((await callAccount("GET", "status")).killSwitch.engaged).toBe(true);
		expect((await callAccount("POST", "release-kill-switch")).killSwitch.engaged).toBe(false);
		const engaged = await callAccount("POST", "engage-kill-switch");
		expect(engaged.killSwitch).toMatchObject({ engaged: true, reason: "api" });
	});

	it("stops at the drawdown limit after an eviction and shows it until the release", async () => {
		await resetAccount();
		const account = getAccount();
		await runInDurableObject(account, async (_instance, { storage }) => {
			storage.kv.put("drawdown", {
				peakEquity: "20000",
				lastEquity: "10000",
				lastFullyPriced: true,
				limitHit: false,
				quotedPrices: {},
			});
			await storage.setAlarm(Date.now());
		});
		await evictDurableObject(account);
		await runDurableObjectAlarm(account);

		const stopped = await callAccount("GET", "status");
		expect(stopped.lastTick?.error).toBeNull();
		expect(stopped.killSwitch).toMatchObject({ engaged: true, reason: "drawdown-limit" });
		expect(stopped.drawdown).toMatchObject({ peakEquity: "20000", limitHit: true });

		await evictDurableObject(account);
		expect((await callAccount("GET", "status")).drawdown).toEqual(stopped.drawdown);
		const released = await callAccount("POST", "release-kill-switch");
		expect(released.killSwitch.engaged).toBe(false);
		expect(released.drawdown).toBeNull();
	});

	it("does not let a waiting release undo a later stop", async () => {
		const account = exports.TradingAccount.getByName("paper-demo");
		await callAccount("POST", "engage-kill-switch");
		await runInDurableObject(account, async (instance) => {
			const release = instance.releaseKillSwitch("early");
			await instance.engageKillSwitch("later");
			await release;
		});
		const { killSwitch } = await callAccount("GET", "status");
		expect(killSwitch).toMatchObject({ engaged: true, reason: "later" });
	});
});

const until = async (condition: () => boolean) => {
	while (!condition()) {
		await scheduler.wait(5);
	}
};

/**
 * Lets `readyCount` quote requests through, then holds the next ones until `resume`. Both sides
 * poll, because a promise cannot be settled from another Durable Object.
 */
function holdQuotes(readyCount: number): { held: () => Promise<void>; resume: () => void } {
	const getQuotes = SyntheticMarketData.prototype.getQuotes;
	let remaining = readyCount;
	let isHeld = false;
	let isResumed = false;
	vi.spyOn(SyntheticMarketData.prototype, "getQuotes").mockImplementation(async function (
		this: SyntheticMarketData,
		instrumentIds,
	) {
		remaining -= 1;
		if (remaining < 0) {
			isHeld = true;
			await until(() => isResumed);
		}
		return getQuotes.call(this, instrumentIds);
	});
	return {
		held: async () => until(() => isHeld),
		resume: () => {
			isResumed = true;
		},
	};
}

async function tradeOnce(): Promise<TradingAccountStatus> {
	await resetAccount();
	await startTick();
	await vi.waitFor(async () => {
		expect((await callAccount("GET", "status")).lastTick).not.toBeNull();
	});
	const status = await callAccount("GET", "status");
	expect(Object.keys(status.positions)).toHaveLength(3);
	return status;
}

describe("control calls and status during trouble", () => {
	const OPEN_ORDER = {
		clientOrderId: "open-buy",
		instrumentId: "BTC-USDT",
		reduceOnly: false,
		status: "open",
		filledQuantity: new Decimal(0),
		averagePrice: null,
		fee: new Decimal(0),
		reason: null,
	} as const;

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])(
		"engages while a tick waits for quotes after %i requests, and opens nothing afterwards",
		async (readyCount) => {
			await resetAccount();
			const { held, resume } = holdQuotes(readyCount);
			await startTick();
			await held();
			const engaged = await callAccount("POST", "engage-kill-switch");
			expect(engaged.killSwitch).toMatchObject({ engaged: true, reason: "api" });
			resume();
			await vi.waitFor(async () => {
				const { lastTick } = await callAccount("GET", "status");
				expect(lastTick?.time).toBeGreaterThanOrEqual(engaged.killSwitch.changedAt ?? Infinity);
			});
			const { positions, recentOrders } = await callAccount("GET", "status");
			expect(positions).toEqual(engaged.positions);
			expect(recentOrders.filter(({ status }) => status === "filled")).toHaveLength(
				Object.keys(engaged.positions).length,
			);
		},
	);

	it("cancels opening orders after engaging, also when the object restarts in between", async () => {
		await resetAccount();
		const openOrders: Array<OrderReport> = [OPEN_ORDER];
		vi.spyOn(PaperExchange.prototype, "getOpenOrders").mockImplementation(async () => openOrders);
		const cancelOrder = vi
			.spyOn(PaperExchange.prototype, "cancelOrder")
			.mockImplementation(async () => {
				openOrders.length = 0;
			});
		const { held, resume } = holdQuotes(0);
		await startTick();
		await held();
		await callAccount("POST", "engage-kill-switch");
		expect(cancelOrder).not.toHaveBeenCalled();

		await runInDurableObject(getAccount(), async (_instance, ctx) => {
			ctx.abort("restart");
		}).catch(() => null);
		resume();
		await vi.waitFor(() => {
			expect(cancelOrder).toHaveBeenCalledWith("BTC-USDT", "open-buy");
		}, 4000);
		expect((await callAccount("GET", "status")).killSwitch.engaged).toBe(true);
	});

	it("cancels opening orders before a release that overtakes the cancellation", async () => {
		await resetAccount();
		vi.spyOn(PaperExchange.prototype, "getOpenOrders").mockResolvedValue([OPEN_ORDER]);
		const engagedAtCancel: Array<boolean> = [];
		vi.spyOn(PaperExchange.prototype, "cancelOrder").mockImplementation(async () => {
			const { killSwitch } = await callAccount("GET", "status");
			engagedAtCancel.push(killSwitch.engaged);
		});
		await runInDurableObject(getAccount(), async (instance) => {
			await Promise.all([instance.engageKillSwitch("first"), instance.releaseKillSwitch("owner")]);
		});
		expect(engagedAtCancel[0]).toBe(true);
		expect((await callAccount("GET", "status")).killSwitch.engaged).toBe(false);
	});

	it("cancels without an extra equity reading, and keeps the time of the next tick", async () => {
		await resetAccount();
		await startTick();
		await vi.waitFor(async () => {
			expect((await callAccount("GET", "status")).lastTick).not.toBeNull();
		});
		const before = await callAccount("GET", "status");
		const getOpenOrders = vi.spyOn(PaperExchange.prototype, "getOpenOrders");
		const getQuotes = vi.spyOn(SyntheticMarketData.prototype, "getQuotes");

		await callAccount("POST", "engage-kill-switch");
		await vi.waitFor(async () => {
			expect(getOpenOrders).toHaveBeenCalled();
			expect((await callAccount("GET", "status")).nextTickAt).toBe(before.nextTickAt);
		});
		expect(getQuotes).not.toHaveBeenCalled();
		expect((await callAccount("GET", "status")).lastTick).toEqual(before.lastTick);
	});

	it("stays engaged when a release cannot cancel the opening orders", async () => {
		await resetAccount();
		vi.spyOn(PaperExchange.prototype, "getOpenOrders").mockResolvedValue([OPEN_ORDER]);
		vi.spyOn(PaperExchange.prototype, "cancelOrder").mockRejectedValue(new Error("refused"));
		await callAccount("POST", "engage-kill-switch");
		await runInDurableObject(getAccount(), async (instance) => {
			await expect(instance.releaseKillSwitch("owner")).rejects.toThrow("refused");
		});
		expect((await callAccount("GET", "status")).killSwitch.engaged).toBe(true);
	});

	it("lets a release wait for the tick, and skips it when a stop occurs meanwhile", async () => {
		await resetAccount();
		await callAccount("POST", "engage-kill-switch");
		await vi.waitFor(async () => {
			expect((await callAccount("GET", "status")).lastTick).not.toBeNull();
		});
		const { held, resume } = holdQuotes(0);
		await runInDurableObject(getAccount(), async (_instance, { storage }) => {
			await storage.setAlarm(Date.now());
		});
		await held();
		const release = callAccount("POST", "release-kill-switch");
		expect((await callAccount("GET", "status")).killSwitch.engaged).toBe(true);
		await runInDurableObject(getAccount(), async (instance) => instance.engageKillSwitch("later"));
		resume();
		expect((await release).killSwitch).toMatchObject({ engaged: true, reason: "later" });
	});

	it("answers engage, release and status from stored prices while market data fails", async () => {
		await resetAccount();
		await startTick();
		await vi.waitFor(async () => {
			expect((await callAccount("GET", "status")).recentOrders).toHaveLength(3);
			expect((await callAccount("GET", "status")).lastTick).not.toBeNull();
		});
		const requests = [
			vi.spyOn(SyntheticMarketData.prototype, "getQuotes"),
			vi.spyOn(SyntheticMarketData.prototype, "getInstruments"),
			vi.spyOn(SyntheticMarketData.prototype, "getCandles"),
		];
		for (const request of requests) {
			request.mockRejectedValue(new Error("unavailable"));
		}
		const stored = { price: "50000", timestamp: Date.now() - 60_000 };
		await runInDurableObject(getAccount(), async (_instance, { storage }) => {
			storage.kv.put("paper-ledger", { cash: "1000", positions: { "BTC-USDT": "0.02" } });
			storage.kv.put("last-prices", { "BTC-USDT": stored, "ETH-USDT": stored });
		});

		const status = await callAccount("GET", "status");
		expect(status).toMatchObject({
			equity: "2000",
			cash: "1000",
			positions: { "BTC-USDT": "0.02" },
		});
		expect(status.lastPrices).toEqual({
			"BTC-USDT": { ...stored, ageMs: expect.any(Number) },
		});
		expect(status.lastPrices["BTC-USDT"]?.ageMs).toBeGreaterThanOrEqual(60_000);
		for (const request of requests) {
			expect(request).not.toHaveBeenCalled();
		}

		await runDurableObjectAlarm(getAccount());
		expect((await callAccount("GET", "status")).lastTick?.error).toContain("unavailable");
		expect((await callAccount("POST", "engage-kill-switch")).killSwitch.engaged).toBe(true);
		expect((await callAccount("POST", "release-kill-switch")).killSwitch.engaged).toBe(false);
	});

	it("accepts a flatten without prices, shows it, and finishes it after an eviction", async () => {
		const before = await tradeOnce();
		const getQuotes = vi
			.spyOn(SyntheticMarketData.prototype, "getQuotes")
			.mockRejectedValue(new Error("unavailable"));
		const requested = await callAccount("POST", "flatten");
		expect(requested.killSwitch).toMatchObject({
			engaged: true,
			flatten: { requestedAt: requested.killSwitch.changedAt },
		});
		await vi.waitFor(async () => {
			expect(getQuotes).toHaveBeenCalled();
			expect((await callAccount("GET", "status")).nextTickAt).toBe(before.nextTickAt);
		});

		const repeated = await callAccount("POST", "flatten");
		expect(repeated.killSwitch).toEqual(requested.killSwitch);
		expect(repeated.nextTickAt).toBe(before.nextTickAt);
		expect(repeated.positions).toEqual(before.positions);

		await evictDurableObject(getAccount());
		getQuotes.mockRestore();
		await runDurableObjectAlarm(getAccount());
		const flat = await callAccount("GET", "status");
		expect(flat.positions).toEqual({});
		expect(flat.killSwitch.engaged).toBe(true);
		expect(flat.killSwitch.flatten).toBeUndefined();
	});

	it.each(["tick", "release"])(
		"sells the others while one coin has no quote, then ends with a %s after an eviction",
		async (end) => {
			const { nextTickAt, positions } = await tradeOnce();
			const getQuotes = SyntheticMarketData.prototype.getQuotes;
			const spy = vi
				.spyOn(SyntheticMarketData.prototype, "getQuotes")
				.mockImplementation(async function (this: SyntheticMarketData, instrumentIds) {
					return getQuotes.call(
						this,
						instrumentIds.filter((id) => id !== "BTC-USDT"),
					);
				});
			await callAccount("POST", "flatten");
			const unsold = { "BTC-USDT": positions["BTC-USDT"] };
			await vi.waitFor(async () => {
				const status = await callAccount("GET", "status");
				expect(status.positions).toEqual(unsold);
				expect(status.killSwitch.flatten).toBeDefined();
				expect(status.nextTickAt).toBe(nextTickAt);
			});

			await evictDurableObject(getAccount());
			spy.mockRestore();
			if (end === "release") {
				await callAccount("POST", "release-kill-switch");
			}
			await runDurableObjectAlarm(getAccount());
			const ended = await callAccount("GET", "status");
			expect(ended.killSwitch.flatten).toBeUndefined();
			expect(ended.killSwitch.engaged).toBe(end === "tick");
			expect(ended.positions).toEqual(end === "tick" ? {} : unsold);
		},
	);

	it("starts a flatten that arrives while an earlier stop is carried out", async () => {
		await tradeOnce();
		let isResumed = false;
		const getOpenOrders = vi
			.spyOn(PaperExchange.prototype, "getOpenOrders")
			.mockImplementation(async () => {
				await until(() => isResumed);
				return [];
			});
		await callAccount("POST", "engage-kill-switch");
		await vi.waitFor(() => {
			expect(getOpenOrders).toHaveBeenCalled();
		});
		await runInDurableObject(getAccount(), async (instance) => {
			isResumed = true;
			await instance.flatten("owner");
		});
		await waitForFlatten();
		expect((await callAccount("GET", "status")).positions).toEqual({});
	});

	it("does not let a waiting release cancel a flatten that is requested again", async () => {
		await tradeOnce();
		vi.spyOn(SyntheticMarketData.prototype, "getQuotes").mockRejectedValue(
			new Error("unavailable"),
		);
		await callAccount("POST", "flatten");
		await runInDurableObject(getAccount(), async (instance) => {
			await Promise.all([instance.releaseKillSwitch("early"), instance.flatten("again")]);
		});
		const { killSwitch } = await callAccount("GET", "status");
		expect(killSwitch).toMatchObject({ engaged: true, flatten: {} });
	});

	it("releases although the flatten finishes while the release waits", async () => {
		await tradeOnce();
		const { held, resume } = holdQuotes(0);
		await callAccount("POST", "flatten");
		await held();
		await runInDurableObject(getAccount(), async (instance) => {
			const release = instance.releaseKillSwitch("owner");
			resume();
			await release;
		});
		const released = await callAccount("GET", "status");
		expect(released.killSwitch.engaged).toBe(false);
		expect(released.positions).toEqual({});
	});

	it("shows no equity, instead of failing, when a position has no last price", async () => {
		await resetAccount();
		await runInDurableObject(getAccount(), async (_instance, { storage }) => {
			storage.kv.put("paper-ledger", { cash: "1000", positions: { "BTC-USDT": "0.02" } });
		});
		expect(await callAccount("GET", "status")).toMatchObject({
			equity: null,
			positions: { "BTC-USDT": "0.02" },
			lastPrices: {},
		});
	});
});

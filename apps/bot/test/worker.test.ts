import {
	createExecutionContext,
	createScheduledController,
	evictDurableObject,
	runInDurableObject,
	runDurableObjectAlarm,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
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

		const flat = await callAccount("POST", "flatten");
		expect(flat.positions).toEqual({});
		expect(flat.killSwitch.engaged).toBe(true);

		await evictDurableObject(account);
		expect((await callAccount("GET", "status")).killSwitch.engaged).toBe(true);
		expect((await callAccount("POST", "release-kill-switch")).killSwitch.engaged).toBe(false);
		const engaged = await callAccount("POST", "engage-kill-switch");
		expect(engaged.killSwitch).toMatchObject({ engaged: true, reason: "api" });
	});

	it("stops at the drawdown limit after an eviction and shows it until the release", async () => {
		const account = exports.TradingAccount.getByName("paper-demo");
		await callAccount("POST", "release-kill-switch");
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

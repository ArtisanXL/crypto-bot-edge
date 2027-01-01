import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { TRADING_ACCOUNTS } from "../src/accounts.ts";
import type { TradingAccountStatus } from "../src/trading-account.ts";

const WAITING = "paper-trend-basket";
const DEMO = "paper-demo";
const TICKERS = "https://openapi.okx.com/api/v5/market/tickers?instType=SPOT";
const INSTRUMENTS = "https://openapi.okx.com/api/v5/public/instruments?instType=SPOT";

type Reply = (signal: AbortSignal | null | undefined) => Response | Promise<Response>;

const requests: Array<string> = [];
const replies = new Map<string, Reply>();

const okxAnswer = (data: unknown) => Response.json({ code: "0", msg: "", data });
const refusal = () =>
	Response.json({ code: "50011", msg: "Rate limit reached", data: [] }, { status: 429 });

function serveOkx(quoteAgeMs = 250): void {
	replies.set(TICKERS, () =>
		okxAnswer([
			{
				instId: "BTC-USDT",
				bidPx: "87654.3",
				askPx: "87654.4",
				volCcy24h: "1000000",
				ts: String(Date.now() - quoteAgeMs),
			},
		]),
	);
	replies.set(INSTRUMENTS, () =>
		okxAnswer([
			{
				instId: "BTC-USDT",
				baseCcy: "BTC",
				quoteCcy: "USDT",
				instCategory: "1",
				state: "live",
				listTime: "1606468572000",
				tickSz: "0.1",
				lotSz: "0.00000001",
				minSz: "0.00001",
			},
		]),
	);
}

const getAccount = (id: string) => exports.TradingAccount.getByName(id);

async function call(id: string, method: string, action: string): Promise<TradingAccountStatus> {
	const response = await exports.default.fetch(`https://bot.example/accounts/${id}/${action}`, {
		method,
		headers: { authorization: `Bearer ${env.API_TOKEN}` },
	});
	expect(response.status).toBe(200);
	return response.json();
}

const getStatus = async (id: string) => call(id, "GET", "status");

/** Runs one tick to its end, whether or not it fails. */
async function tick(id: string): Promise<TradingAccountStatus> {
	await runInDurableObject(getAccount(id), async (_instance, { storage }) => {
		await storage.setAlarm(Date.now() + 60_000);
	});
	expect(await runDurableObjectAlarm(getAccount(id))).toBe(true);
	return getStatus(id);
}

beforeEach(async () => {
	requests.length = 0;
	replies.clear();
	vi.spyOn(Math, "random").mockReturnValue(0);
	vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
		requests.push(url);
		const reply = replies.get(url);
		if (!reply) {
			throw new Error(`Unexpected request: ${url}`);
		}
		return reply(init?.signal);
	});
	for (const id of [WAITING, DEMO]) {
		await runInDurableObject(getAccount(id), async (_instance, { storage }) => {
			await storage.deleteAll();
		});
		await evictDurableObject(getAccount(id));
	}
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("the waiting trend basket account", () => {
	it("has the settings of the backtest at 20 bps, plus those of the paper run", () => {
		const account = TRADING_ACCOUNTS.get(WAITING);
		expect(account).toMatchObject({ marketData: "okx", isWaiting: true });
		const config = JSON.stringify(account?.config);
		expect(JSON.parse(config)).toEqual({
			id: WAITING,
			mode: "paper",
			strategy: { kind: "trend-basket" },
			risk: {
				maxPositionWeight: "0.2",
				maxGrossExposure: "1",
				maxDailyLoss: "0.03",
				maxDrawdown: "0.2",
				maxQuoteAgeMs: 30_000,
				maxUnpricedWeight: "0.2",
				maxSpread: "0.02",
			},
			execution: {
				cashBuffer: "0.01",
				minTradeWeight: "0",
				driftBand: "0.2",
				planTtlMs: 3_600_000,
				missingCandleGraceMs: 2_100_000,
				earliestDecisionMs: 300_000,
				unknownOrderGraceMs: 120_000,
			},
			paper: { initialCash: "1000", feeRate: "0.001", slippageRate: "0.0005" },
		});
	});

	it("reads OKX, but makes no decision and no order, also after an eviction", async () => {
		serveOkx();
		await tick(WAITING);
		await evictDurableObject(getAccount(WAITING));
		const status = await tick(WAITING);

		expect(status).toMatchObject({
			marketData: "okx",
			isWaiting: true,
			cash: "1000",
			equity: "1000",
			positions: {},
			latestCycle: null,
			recentOrders: [],
			lastTick: { error: null, isGood: true },
		});
		expect(new Set(requests)).toEqual(new Set([TICKERS, INSTRUMENTS]));
	});

	it("shows quote ages and the share of refused requests over its ticks", async () => {
		serveOkx(1000);
		await tick(WAITING);
		await evictDurableObject(getAccount(WAITING));
		serveOkx(45_000);
		const serveTickers = replies.get(TICKERS);
		let tries = 0;
		replies.set(TICKERS, (signal) => {
			tries += 1;
			return tries === 1 || !serveTickers ? refusal() : serveTickers(signal);
		});
		const { dataQuality, lastTick } = await tick(WAITING);

		expect(lastTick?.requests).toEqual({ sent: 3, refused: 1, failed: 0 });
		expect(lastTick?.quoteAgesMs?.["BTC-USDT"]).toBeGreaterThanOrEqual(45_000);
		expect(dataQuality).toMatchObject({
			tickCount: 2,
			goodTickCount: 2,
			requests: { sent: 5, refused: 1, failed: 0 },
			refusedShare: 0.2,
			quoteAges: { "BTC-USDT": { sampleCount: 2, staleShare: 0.5 } },
		});
		expect(dataQuality.quoteAges["BTC-USDT"]?.maxMs).toBe(lastTick?.quoteAgesMs?.["BTC-USDT"]);
	});

	it("fails its ticks while OKX is down, and still schedules the next one", async () => {
		replies.set(TICKERS, () => new Response("bad gateway", { status: 502 }));
		replies.set(INSTRUMENTS, () => new Response("bad gateway", { status: 502 }));
		const failed = await tick(WAITING);

		expect(failed.lastTick).toMatchObject({
			isGood: false,
			error: expect.stringContaining("HTTP 502"),
			requests: { sent: 6, refused: 0, failed: 6 },
		});
		expect(failed.nextTickAt).toBeGreaterThan(Date.now());
		expect(failed.dataQuality).toMatchObject({ tickCount: 1, goodTickCount: 0 });

		serveOkx();
		const recovered = await tick(WAITING);
		expect(recovered.lastTick).toMatchObject({ isGood: true, error: null });
		expect(recovered.dataQuality).toMatchObject({ tickCount: 2, goodTickCount: 1 });
	});

	it("answers status, kill switch and release while OKX does not answer", async () => {
		let isDown = true;
		const hang: Reply = async () => {
			while (isDown) {
				await scheduler.wait(5);
			}
			throw new Error("connection lost");
		};
		replies.set(TICKERS, hang);
		await runInDurableObject(getAccount(WAITING), async (instance) => instance.ensureRunning());
		await vi.waitFor(() => {
			expect(requests).toContain(TICKERS);
		});

		expect((await getStatus(WAITING)).killSwitch.engaged).toBe(false);
		const engaged = await call(WAITING, "POST", "engage-kill-switch");
		expect(engaged).toMatchObject({ lastTick: null, killSwitch: { engaged: true } });
		const release = call(WAITING, "POST", "release-kill-switch");
		isDown = false;
		expect((await release).killSwitch.engaged).toBe(false);
	});
});

describe("the demo account next to it", () => {
	it("trades made-up prices without an outgoing request, and keeps its orders", async () => {
		const traded = await tick(DEMO);
		expect(traded).toMatchObject({
			marketData: "synthetic",
			isWaiting: false,
			lastTick: { error: null, isGood: true },
			dataQuality: { tickCount: 1, goodTickCount: 1, refusedShare: null, quoteAges: {} },
		});
		expect(traded.recentOrders.map(({ status }) => status)).toEqual(["filled", "filled", "filled"]);

		serveOkx();
		await tick(WAITING);
		requests.length = 0;
		await evictDurableObject(getAccount(DEMO));
		const later = await tick(DEMO);
		expect(later.recentOrders).toEqual(traded.recentOrders);
		expect(later.positions).toEqual(traded.positions);
		expect(requests).toEqual([]);
	});
});

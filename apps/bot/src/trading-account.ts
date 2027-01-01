import type {
	CycleRecord,
	DrawdownState,
	KillSwitchState,
	LastPrice,
	OrderRecord,
	RiskDay,
} from "@crypto-bot-edge/core";
import { AccountEngine, createStrategy, DAY_MS } from "@crypto-bot-edge/core";
import {
	OkxMarketData,
	OkxUniverseSource,
	PaperExchange,
	SYNTHETIC_INSTRUMENTS,
	SyntheticMarketData,
} from "@crypto-bot-edge/exchanges";
import { DurableObject } from "cloudflare:workers";
import type { BotAccount } from "./accounts.ts";
import { TRADING_ACCOUNTS } from "./accounts.ts";
import { migrate, SqlAccountStore, SqlPaperStore, SqlTickStore } from "./sql-stores.ts";
import type { DataQuality, TickRecord } from "./tick-records.ts";
import { summarizeTicks } from "./tick-records.ts";

/** Time between equity checks, in milliseconds. */
const TICK_INTERVAL_MS = 300_000;
/** Set while a stop still has to cancel the opening orders and start its flatten. */
const PENDING_STOP_KEY = "cancellation-pending";
const NEXT_TICK_KEY = "next-tick-at";
const RECENT_ORDER_COUNT = 20;
/** Period that the data quality covers, in milliseconds. */
const MEASURED_MS = 7 * DAY_MS;

/** Decimal values are strings. Times are UTC epoch ms. */
export interface TradingAccountStatus {
	id: string;
	mode: string;
	/** Source of its prices. */
	marketData: BotAccount["marketData"];
	/** True while it has no start day, and so makes no decision. */
	isWaiting: boolean;
	strategy: { id: string; version: string };
	killSwitch: KillSwitchState;
	/** Cash plus all positions at their last prices. Null when a position has no last price. */
	equity: string | null;
	cash: string;
	positions: Record<string, string>;
	/** By position. The age is in milliseconds, at the time of this answer. */
	lastPrices: Record<string, LastPrice & { ageMs: number }>;
	riskDay: RiskDay | null;
	/** Null until the first valid equity reading, also after the release of a breach. */
	drawdown: DrawdownState | null;
	latestCycle: CycleRecord | null;
	recentOrders: Array<OrderRecord>;
	lastTick: TickRecord | null;
	nextTickAt: number | null;
	/** Over the ticks of the last 7 days. */
	dataQuality: DataQuality;
}

const clock = { now: () => Date.now() };

function createSyntheticMarketData(): SyntheticMarketData {
	return new SyntheticMarketData({
		instruments: SYNTHETIC_INSTRUMENTS,
		seed: 1,
		spreadRate: 0.0002,
		clock,
	});
}

/** Owns one trading account. Its name must be the id of a configured account. */
export class TradingAccount extends DurableObject<Env> {
	readonly #config;
	readonly #account: BotAccount;
	readonly #strategy;
	readonly #store: SqlAccountStore;
	readonly #exchange: PaperExchange;
	readonly #engine: AccountEngine;
	readonly #ticks: SqlTickStore;
	/** Null for an account with made-up prices. */
	readonly #okx: OkxMarketData | null;
	/** Identifies the newest stop command since the start of this object. */
	#lastStopId: string | null = null;
	#queue: Promise<unknown> = Promise.resolve();

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		const account = TRADING_ACCOUNTS.get(ctx.id.name ?? "");
		if (!account) {
			throw new Error("Unknown trading account");
		}
		const { config } = account;
		migrate(ctx.storage);
		this.#account = account;
		this.#okx = account.marketData === "okx" ? new OkxMarketData({ clock }) : null;
		this.#ticks = new SqlTickStore(ctx.storage);
		const marketData = this.#okx ?? createSyntheticMarketData();
		this.#config = config;
		this.#strategy = createStrategy(config.strategy);
		this.#store = new SqlAccountStore(ctx.storage, (event) => {
			console.log({ message: event.type, accountId: config.id, ...event });
		});
		this.#exchange = new PaperExchange({
			marketData,
			store: new SqlPaperStore(ctx.storage),
			lastPrices: this.#store,
			isOpeningAllowed: () => !this.#store.getKillSwitch().engaged,
			quoteFreshness: { clock, maxAgeMs: config.risk.maxQuoteAgeMs },
			maxSpread: config.risk.maxSpread,
			...config.paper,
		});
		this.#engine = new AccountEngine({
			config,
			strategy: this.#strategy,
			marketData,
			exchange: this.#exchange,
			store: this.#store,
			clock,
			...(this.#okx && { universeSource: new OkxUniverseSource(this.#okx) }),
		});
	}

	/** Starts the alarm loop, or restarts it when it has stopped. */
	async ensureRunning(): Promise<void> {
		const alarm = await this.ctx.storage.getAlarm();
		if (alarm === null) {
			await this.ctx.storage.setAlarm(Date.now());
		}
	}

	override async alarm(): Promise<void> {
		if (this.ctx.storage.kv.get<boolean>(PENDING_STOP_KEY)) {
			await this.#finishStop();
			return;
		}
		const nextTickAt = Date.now() + TICK_INTERVAL_MS;
		this.ctx.storage.kv.put(NEXT_TICK_KEY, nextTickAt);
		await this.ctx.storage.setAlarm(nextTickAt);
		let error: string | null = null;
		let isGood = false;
		try {
			const canDecide = !this.#account.isWaiting;
			const { hasFreshPrices } = await this.#serialize(async () =>
				this.#engine.tick({ canDecide }),
			);
			isGood = hasFreshPrices;
		} catch (error_) {
			error = String(error_);
			console.error({ message: "tick-failed", accountId: this.#config.id, error });
		}
		const tick = { time: Date.now(), error, isGood, ...this.#okx?.takeMeasurement() };
		this.#ticks.save(tick);
		if (this.#okx) {
			console.log({ message: "tick-measured", accountId: this.#config.id, ...tick });
		}
	}

	/** Reads only what is stored, so it also answers while market data is unavailable. */
	async getStatus(): Promise<TradingAccountStatus> {
		const { cash, equity, positions } = this.#exchange.getStoredAccount();
		const now = Date.now();
		return {
			id: this.#config.id,
			mode: this.#config.mode,
			marketData: this.#account.marketData,
			isWaiting: this.#account.isWaiting,
			strategy: { id: this.#strategy.id, version: this.#strategy.version },
			killSwitch: this.#store.getKillSwitch(),
			equity: equity?.toString() ?? null,
			cash: cash.toString(),
			positions: Object.fromEntries(
				[...positions].map(([id, { quantity }]) => [id, quantity.toString()]),
			),
			lastPrices: Object.fromEntries(
				[...positions].flatMap(([id, { lastPrice }]) =>
					lastPrice ? [[id, { ...lastPrice, ageMs: now - lastPrice.timestamp }]] : [],
				),
			),
			riskDay: this.#store.getRiskDay(),
			drawdown: this.#store.getDrawdown(),
			latestCycle: this.#store.getLatestCycle(),
			recentOrders: this.#store.getRecentOrders(RECENT_ORDER_COUNT),
			lastTick: this.#ticks.getLast(),
			nextTickAt: await this.ctx.storage.getAlarm(),
			dataQuality: summarizeTicks(
				this.#ticks
					.getRecent(MEASURED_MS / TICK_INTERVAL_MS)
					.filter(({ time }) => time > now - MEASURED_MS),
				this.#config.risk.maxQuoteAgeMs,
			),
		};
	}

	/**
	 * Takes effect at once, even while a tick is submitting orders, and returns once it is stored.
	 * The alarm, stored in the same write, then cancels the opening orders, also after a restart.
	 */
	async engageKillSwitch(reason: string): Promise<void> {
		this.#engine.engageKillSwitch(reason);
		this.#lastStopId = crypto.randomUUID();
		await this.#scheduleStop();
	}

	/**
	 * Waits for a tick in progress, and cancels the opening orders that the alarm has not canceled
	 * yet. Ends an open flatten. Does nothing else when a stop was commanded or the drawdown limit was
	 * hit during that wait, because the release was not meant for it.
	 */
	async releaseKillSwitch(reason: string): Promise<void> {
		const readStop = () => {
			const { flatten: _flatten, ...killSwitch } = this.#store.getKillSwitch();
			const isLimitHit = this.#store.getDrawdown()?.limitHit ?? false;
			return JSON.stringify([this.#lastStopId, killSwitch, isLimitHit]);
		};
		const requestedFor = readStop();
		await this.#serialize(async () => {
			if (this.#store.getKillSwitch().engaged) {
				await this.#engine.cancelOpeningOrders();
			}
			if (readStop() === requestedFor) {
				this.#engine.releaseKillSwitch(reason);
			} else {
				console.warn({ message: "kill-switch-release-skipped", accountId: this.#config.id });
			}
		});
	}

	/**
	 * Engages the kill switch and returns once the flatten is stored. The alarm, stored in the same
	 * write, then starts to sell, and every tick continues until only dust is left. While a flatten is
	 * open, this only stops a release that is still waiting.
	 */
	async flatten(reason: string): Promise<void> {
		const isNew = this.#engine.requestFlatten(reason);
		this.#lastStopId = crypto.randomUUID();
		if (isNew) {
			await this.#scheduleStop();
		}
	}

	async #scheduleStop(): Promise<void> {
		this.ctx.storage.kv.put(PENDING_STOP_KEY, true);
		await this.ctx.storage.setAlarm(Date.now());
	}

	/**
	 * Cancels the opening orders and starts an open flatten, then puts the alarm back to the next
	 * tick. It does not tick itself, because the drawdown limit relies on equity readings that are a
	 * full interval apart. That tick repeats what failed.
	 */
	async #finishStop(): Promise<void> {
		await this.#serialize(async () => {
			if (this.#store.getKillSwitch().engaged) {
				await this.#tryStep("cancel-opening-orders", async () =>
					this.#engine.cancelOpeningOrders(),
				);
				await this.#tryStep("flatten", async () => this.#engine.continueFlatten());
			}
			this.ctx.storage.kv.delete(PENDING_STOP_KEY);
			await this.ctx.storage.setAlarm(this.ctx.storage.kv.get<number>(NEXT_TICK_KEY) ?? Date.now());
		});
	}

	async #tryStep(name: string, step: () => Promise<void>): Promise<void> {
		try {
			await step();
		} catch (error) {
			console.error({
				message: `${name}-failed`,
				accountId: this.#config.id,
				error: String(error),
			});
		}
	}

	/** Runs tasks one at a time, because other events can interleave at every await. */
	async #serialize<T>(task: () => Promise<T>): Promise<T> {
		const result = this.#queue.then(task);
		this.#queue = result.catch(() => null);
		return result;
	}
}

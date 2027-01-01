import type {
	CycleRecord,
	DrawdownState,
	KillSwitchState,
	OrderRecord,
	RiskDay,
} from "@crypto-bot-edge/core";
import { AccountEngine, createStrategy } from "@crypto-bot-edge/core";
import {
	PaperExchange,
	SYNTHETIC_INSTRUMENTS,
	SyntheticMarketData,
} from "@crypto-bot-edge/exchanges";
import { DurableObject } from "cloudflare:workers";
import { TRADING_ACCOUNTS } from "./accounts.ts";
import { migrate, SqlAccountStore, SqlPaperStore } from "./sql-stores.ts";

/** Time between equity checks, in milliseconds. */
const TICK_INTERVAL_MS = 300_000;
const RECENT_ORDER_COUNT = 20;

/** Decimal values are strings. Times are UTC epoch ms. */
export interface TradingAccountStatus {
	id: string;
	mode: string;
	marketData: "synthetic";
	strategy: { id: string; version: string };
	killSwitch: KillSwitchState;
	equity: string;
	cash: string;
	positions: Record<string, string>;
	riskDay: RiskDay | null;
	/** Null until the first valid equity reading, also after the release of a breach. */
	drawdown: DrawdownState | null;
	latestCycle: CycleRecord | null;
	recentOrders: Array<OrderRecord>;
	lastTick: TickOutcome | null;
	nextTickAt: number | null;
}

interface TickOutcome {
	time: number;
	error: string | null;
}

/** Owns one trading account. Its name must be the id of a configured account. */
export class TradingAccount extends DurableObject<Env> {
	readonly #config;
	readonly #strategy;
	readonly #store: SqlAccountStore;
	readonly #exchange: PaperExchange;
	readonly #engine: AccountEngine;
	#queue: Promise<unknown> = Promise.resolve();

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		const config = TRADING_ACCOUNTS.get(ctx.id.name ?? "");
		if (!config) {
			throw new Error("Unknown trading account");
		}
		migrate(ctx.storage);
		const clock = { now: () => Date.now() };
		const marketData = new SyntheticMarketData({
			instruments: SYNTHETIC_INSTRUMENTS,
			seed: 1,
			spreadRate: 0.0002,
			clock,
		});
		this.#config = config;
		this.#strategy = createStrategy(config.strategy);
		this.#store = new SqlAccountStore(ctx.storage, (event) => {
			console.log({ message: event.type, accountId: config.id, ...event });
		});
		this.#exchange = new PaperExchange({
			marketData,
			store: new SqlPaperStore(ctx.storage),
			lastPrices: this.#store,
			quoteFreshness: { clock, maxAgeMs: config.risk.maxQuoteAgeMs },
			...config.paper,
		});
		this.#engine = new AccountEngine({
			config,
			strategy: this.#strategy,
			marketData,
			exchange: this.#exchange,
			store: this.#store,
			clock,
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
		await this.ctx.storage.setAlarm(Date.now() + TICK_INTERVAL_MS);
		let error: string | null = null;
		try {
			await this.#serialize(async () => this.#engine.tick());
		} catch (error_) {
			error = String(error_);
			console.error({ message: "tick-failed", accountId: this.#config.id, error });
		}
		this.ctx.storage.kv.put<TickOutcome>("last-tick", { time: Date.now(), error });
	}

	async getStatus(): Promise<TradingAccountStatus> {
		const snapshot = await this.#exchange.getSnapshot();
		return {
			id: this.#config.id,
			mode: this.#config.mode,
			marketData: "synthetic",
			strategy: { id: this.#strategy.id, version: this.#strategy.version },
			killSwitch: this.#store.getKillSwitch(),
			equity: snapshot.equity.toString(),
			cash: snapshot.cash.toString(),
			positions: Object.fromEntries(
				[...snapshot.positions].map(([id, quantity]) => [id, quantity.toString()]),
			),
			riskDay: this.#store.getRiskDay(),
			drawdown: this.#store.getDrawdown(),
			latestCycle: this.#store.getLatestCycle(),
			recentOrders: this.#store.getRecentOrders(RECENT_ORDER_COUNT),
			lastTick: this.ctx.storage.kv.get<TickOutcome>("last-tick") ?? null,
			nextTickAt: await this.ctx.storage.getAlarm(),
		};
	}

	/** Takes effect at once, even while a tick is submitting orders. */
	async engageKillSwitch(reason: string): Promise<void> {
		this.#engine.engageKillSwitch(reason);
		await this.#serialize(async () => this.#engine.cancelOpeningOrders());
	}

	/**
	 * Waits for a tick in progress. Does nothing when the switch was engaged or the drawdown limit
	 * was hit during that wait, because the owner did not know about it.
	 */
	async releaseKillSwitch(reason: string): Promise<void> {
		const readStop = () =>
			JSON.stringify([this.#store.getKillSwitch(), this.#store.getDrawdown()?.limitHit ?? false]);
		const requestedFor = readStop();
		await this.#serialize(async () => {
			if (readStop() === requestedFor) {
				this.#engine.releaseKillSwitch(reason);
			} else {
				console.warn({ message: "kill-switch-release-skipped", accountId: this.#config.id });
			}
		});
	}

	async flatten(reason: string): Promise<void> {
		this.#engine.engageKillSwitch(reason);
		await this.#serialize(async () => this.#engine.flatten());
	}

	/** Runs tasks one at a time, because other events can interleave at every await. */
	async #serialize<T>(task: () => Promise<T>): Promise<T> {
		const result = this.#queue.then(task);
		this.#queue = result.catch(() => null);
		return result;
	}
}

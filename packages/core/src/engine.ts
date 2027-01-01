import type { TradingAccountConfig } from "./config.ts";
import { Decimal } from "./decimal.ts";
import type { AccountSnapshot, Exchange, OrderReport } from "./exchange.ts";
import type { Candle, Instrument, MarketData, Quote } from "./market.ts";
import { isFreshQuote, isValidQuote, isWithinMaxSpread, midPrice } from "./market.ts";
import type { PlanInput } from "./planner.ts";
import { isDust, planTrades } from "./planner.ts";
import type { RiskDay } from "./risk.ts";
import {
	canSetPrice,
	evaluateOrder,
	hasFreshPrices,
	markDrawdown,
	markRiskDay,
	readEquity,
} from "./risk.ts";
import type {
	AccountEvent,
	AccountStore,
	CycleRecord,
	ExecutedCounts,
	LastPrices,
	OrderRecord,
	CycleSave,
	StrategyBinding,
	StrategyStateRecord,
} from "./store.ts";
import { OrderNotSentError } from "./exchange.ts";
import { UNRESOLVED_STATUSES } from "./store.ts";
import type { JsonValue, Strategy } from "./strategy.ts";
import { assertValidLongModelCounts, assertValidTargets } from "./strategy.ts";
import type { Clock } from "./time.ts";
import { intervalMs, lastClosedOpenTime, utcDay, utcMonthStart } from "./time.ts";
import type { UniverseRecord, UniverseSource } from "./universe.ts";
import { reselectUniverse } from "./universe.ts";

export interface EngineDependencies {
	config: TradingAccountConfig;
	strategy: Strategy;
	marketData: MarketData;
	exchange: Exchange;
	store: AccountStore;
	clock: Clock;
	/** Needed only by a strategy with a monthly universe. */
	universeSource?: UniverseSource;
	/**
	 * False only in backtests: the first breach of the drawdown limit is then recorded, but does
	 * not engage the kill switch. Defaults to true.
	 */
	enforceDrawdownLimit?: boolean;
	/**
	 * Only for backtests: decides on the candle that was the newest closed one this long ago, in
	 * milliseconds. That delays every target and reselection, but no price or limit. Defaults to 0.
	 */
	decisionDelayMs?: number;
}

export interface TickOptions {
	/**
	 * False while the account waits for its start: everything but the decision still runs. Defaults
	 * to true.
	 */
	canDecide?: boolean;
}

export interface TickResult {
	/** Whether the prices that the account was marked to market with were fresh enough. */
	hasFreshPrices: boolean;
}

interface CyclePlanning extends Pick<PlanInput, "minTradeWeight" | "driftBand" | "frozen"> {
	/**
	 * An instrument that is left out has 0. Undefined for a rebalance of a strategy without trend
	 * models. A flatten has an empty map, so that every sale sets its count to 0.
	 */
	longModelCounts: ReadonlyMap<string, number> | undefined;
	/** Instruments that enter the universe in this cycle. Their executed count starts at 0. */
	entrants: ReadonlySet<string>;
	/** Why the candles of a frozen instrument could not be read, by instrument id. */
	candleErrors: ReadonlyMap<string, string>;
}

/** The candles that one decision is made on. */
interface DecisionCandles {
	/** Only of instruments whose newest closed candle has arrived. */
	candles: ReadonlyMap<string, ReadonlyArray<Candle>>;
	/** Instruments of the universe without that candle. */
	missing: ReadonlyArray<string>;
	/** Why the candles could not be read, by instrument id. */
	errors: ReadonlyMap<string, string>;
}

/** The universe to decide on, and what a reselection for it changed. */
interface DecisionUniverse {
	/** Null while no reselection has ever succeeded. Delisted instruments are left out. */
	instrumentIds: ReadonlyArray<string> | null;
	entrants: ReadonlySet<string>;
	/** To save with the cycle. Undefined without a successful reselection. */
	reselected?: UniverseRecord;
	/**
	 * To record once the cycle is saved. A failure also when too many candles are missing after the
	 * wait for late data.
	 */
	event?: Pick<AccountEvent, "type" | "data">;
	/** Why the reselection failed. Undefined when it succeeded or was not due. */
	reselectionError?: string;
}

interface AccountView {
	snapshot: AccountSnapshot;
	instruments: ReadonlyMap<string, Instrument>;
	/** Only valid quotes, including those above the maximum spread, because a sale fills at them. */
	quotes: ReadonlyMap<string, Quote>;
	/**
	 * Mid prices. Covers the universe and every position, except instruments that never
	 * had a valid quote within the maximum spread.
	 */
	lastPrices: ReadonlyMap<string, Decimal>;
	riskDay: RiskDay;
}

/** Deterministic, 32 lowercase hexadecimal characters. */
async function hashJson(value: JsonValue): Promise<string> {
	const bytes = new TextEncoder().encode(JSON.stringify(value));
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest).slice(0, 16)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

/** Deterministic, 32 lowercase hexadecimal characters. */
export async function createClientOrderId(parts: ReadonlyArray<string>): Promise<string> {
	return hashJson([...parts]);
}

function isFlattenOrder(order: OrderRecord): boolean {
	return order.cycleId.startsWith("flatten:");
}

/** Gaps are allowed, because an exchange may have no candle for a time without trades. */
function assertValidCandles(
	instrumentId: string,
	candles: ReadonlyArray<Candle>,
	maxCount: number,
	lengthMs: number,
): void {
	const isValid =
		candles.length <= maxCount &&
		candles.every(
			({ openTime }, index) =>
				openTime % lengthMs === 0 && openTime > (candles[index - 1]?.openTime ?? -Infinity),
		);
	if (!isValid) {
		throw new Error(`Invalid candles for ${instrumentId}`);
	}
}

function findPendingChanges(
	longModelCounts: ReadonlyMap<string, number>,
	executedCounts: ExecutedCounts,
): Set<string> {
	const executed = new Map(Object.entries(executedCounts));
	return new Set(
		[...longModelCounts.keys(), ...executed.keys()].filter(
			(id) => (executed.has(id) ? executed.get(id) : 0) !== (longModelCounts.get(id) ?? 0),
		),
	);
}

/**
 * The executed counts once a cycle is planned, before any of its orders. An instrument with an
 * unresolved order becomes unknown, because its position may still change after planning.
 */
function countsAfterPlanning(input: {
	longModelCounts: ReadonlyMap<string, number>;
	executedCounts: ExecutedCounts;
	isOnTarget: (instrumentId: string) => boolean;
	uncertain: ReadonlySet<string>;
}): ExecutedCounts {
	const { longModelCounts, executedCounts, isOnTarget, uncertain } = input;
	const reached = [...longModelCounts.keys(), ...Object.keys(executedCounts)].filter(isOnTarget);
	return {
		...executedCounts,
		...Object.fromEntries(reached.map((id) => [id, longModelCounts.get(id) ?? 0])),
		...Object.fromEntries([...uncertain].map((id) => [id, null])),
	};
}

/**
 * Runs one trading account. Backtest, paper and live all use this class.
 *
 * `tick`, `cancelOpeningOrders`, `releaseKillSwitch`, `continueFlatten` and `markDelisted` must never
 * overlap; the host serializes them. `engageKillSwitch` and `requestFlatten` are synchronous and may
 * be called while a tick is in progress.
 */
export class AccountEngine {
	readonly #deps: EngineDependencies;
	/**
	 * A successful reselection whose cycle is not saved yet, so that a postponed decision does not
	 * need the source again. After a restart it is selected again from the same data.
	 */
	#unsavedReselection: Awaited<ReturnType<typeof reselectUniverse>> | null = null;

	constructor(deps: EngineDependencies) {
		if (deps.strategy.universe.kind === "monthly" && !deps.universeSource) {
			throw new Error(`Strategy ${deps.strategy.id} needs a universe source`);
		}
		this.#deps = deps;
	}

	/** Ids of all instruments that the strategy may hold now. Empty before the first reselection. */
	getUniverse(): Array<string> {
		const { strategy, store } = this.#deps;
		const instrumentIds =
			strategy.universe.kind === "fixed"
				? strategy.universe.instrumentIds
				: (store.getUniverse()?.instrumentIds ?? []);
		return this.#withoutDelisted(instrumentIds);
	}

	/**
	 * Takes an instrument that can never trade again out of the universe for good. Its slot stays
	 * empty until a later reselection. The host calls this after the position was settled.
	 */
	markDelisted(instrumentId: string): void {
		const { store } = this.#deps;
		const delisted = store.getDelisted();
		if (!delisted.includes(instrumentId)) {
			store.setDelisted([...delisted, instrumentId]);
			this.#unsavedReselection = null;
			this.#record("instrument-delisted", { instrumentId });
		}
	}

	/** Safe to repeat: a closed candle is decided once, and orders are submitted once. */
	async tick({ canDecide = true }: TickOptions = {}): Promise<TickResult> {
		const { config, store, clock } = this.#deps;
		const wasEngaged = store.getKillSwitch().engaged;
		if (wasEngaged) {
			await this.#tryCancelOpeningOrders();
		}
		await this.#reconcileOrders();
		const view = await this.#markToMarket();
		const result = {
			hasFreshPrices: hasFreshPrices({
				limits: config.risk,
				snapshot: view.snapshot,
				universe: this.getUniverse(),
				quotes: view.quotes,
				now: clock.now(),
			}),
		};
		if (!wasEngaged && store.getKillSwitch().engaged) {
			await this.#tryCancelOpeningOrders();
		}
		if (store.getKillSwitch().flatten) {
			await this.continueFlatten();
		} else {
			await this.#executePlannedOrders();
		}
		if (canDecide) {
			await this.#decide();
		}
		return result;
	}

	/**
	 * Records the account's equity for the risk limits, as one reading for the drawdown limit. A
	 * breach engages the kill switch. Makes no decision and sends no order.
	 */
	async markToMarket(): Promise<void> {
		await this.#markToMarket();
	}

	async #markToMarket(): Promise<AccountView> {
		const view = await this.#loadView();
		this.#checkDrawdown(view);
		return view;
	}

	/** An open flatten stays open. */
	engageKillSwitch(reason: string): void {
		const { store, clock } = this.#deps;
		const { flatten } = store.getKillSwitch();
		store.setKillSwitch({
			engaged: true,
			reason,
			changedAt: clock.now(),
			...(flatten && { flatten }),
		});
		this.#record("kill-switch-engaged", { reason });
	}

	/**
	 * Engages the kill switch and stores that every position must be closed. The next ticks sell
	 * until only dust is left; `continueFlatten` starts at once. Returns false, and changes nothing,
	 * while a flatten is already open.
	 */
	requestFlatten(reason: string): boolean {
		const { store, clock } = this.#deps;
		if (store.getKillSwitch().flatten) {
			return false;
		}
		const requestedAt = clock.now();
		store.setKillSwitch({
			engaged: true,
			reason,
			changedAt: requestedAt,
			flatten: { requestedAt },
		});
		this.#record("kill-switch-engaged", { reason });
		this.#record("flatten-requested", { reason });
		return true;
	}

	/**
	 * After a breach of the drawdown limit, the next valid reading becomes the new peak. Ends an open
	 * flatten, and its orders that still wait expire, so that none of them fills later.
	 */
	releaseKillSwitch(reason: string): void {
		const { store, clock } = this.#deps;
		const { flatten } = store.getKillSwitch();
		if (store.getDrawdown()?.limitHit) {
			store.setDrawdown(null);
		}
		const expired = store
			.getOrdersByStatus(["planned"])
			.filter(isFlattenOrder)
			.map((order) =>
				this.#withChanges(order, { status: "expired", reason: "kill-switch-released" }),
			);
		store.setKillSwitch({ engaged: false, reason, changedAt: clock.now() }, expired);
		this.#record("kill-switch-released", { reason });
		if (flatten) {
			this.#record("flatten-canceled", { requestedAt: flatten.requestedAt });
		}
		for (const order of expired) {
			this.#recordOrderUpdate(order);
		}
	}

	/**
	 * Leaves reducing orders, such as protective stops, in place. Tries every opening order, and
	 * throws afterwards when any could not be canceled.
	 */
	async cancelOpeningOrders(): Promise<void> {
		const { exchange } = this.#deps;
		const openOrders = await exchange.getOpenOrders();
		const failures: Array<string> = [];
		for (const order of openOrders.filter((candidate) => !candidate.reduceOnly)) {
			try {
				await exchange.cancelOrder(order.instrumentId, order.clientOrderId);
				this.#record("order-cancel-requested", { clientOrderId: order.clientOrderId });
			} catch (error) {
				failures.push(`${order.clientOrderId}: ${String(error)}`);
			}
		}
		await this.#reconcileOrders();
		if (failures.length > 0) {
			throw new Error(`Could not cancel opening orders: ${failures.join("; ")}`);
		}
	}

	/**
	 * Sells every position with a fresh quote, and ends the open flatten once only dust is left and
	 * no order can change a position anymore. Does nothing without an open flatten.
	 */
	async continueFlatten(): Promise<void> {
		const { store, clock } = this.#deps;
		if (!store.getKillSwitch().flatten) {
			return;
		}
		const view = await this.#loadView();
		const { sellable } = this.#classifyPositions(view);
		if (sellable.size > 0) {
			const createdAt = clock.now();
			await this.#planCycle(
				{
					id: `flatten:${createdAt}`,
					kind: "flatten",
					candleOpenTime: null,
					targets: {},
					createdAt,
				},
				{
					minTradeWeight: new Decimal(0),
					driftBand: new Decimal(0),
					frozen: new Set([...view.snapshot.positions.keys()].filter((id) => !sellable.has(id))),
					longModelCounts: new Map(),
					entrants: new Set(),
					candleErrors: new Map(),
				},
				view,
				{},
			);
		}
		await this.#executePlannedOrders();
		await this.#finishFlatten();
	}

	async #finishFlatten(): Promise<void> {
		const { store } = this.#deps;
		const view = await this.#loadView();
		const { dust } = this.#classifyPositions(view);
		const { flatten, ...killSwitch } = store.getKillSwitch();
		if (
			flatten &&
			dust.size === view.snapshot.positions.size &&
			store.getOrdersByStatus(["planned", ...UNRESOLVED_STATUSES]).length === 0
		) {
			store.setKillSwitch(killSwitch);
			this.#record("flatten-finished", { requestedAt: flatten.requestedAt, dust: [...dust] });
		}
	}

	/**
	 * Which positions a flatten can sell now, and which it leaves as dust. Dust is valued at the mid
	 * price, or at its last price when the spread is above the maximum, so that a bid that is only
	 * briefly low does not end the flatten. One without a fresh quote is in neither set, unless it is
	 * smaller than one lot, and so is one whose sale is still on its way.
	 */
	#classifyPositions(view: AccountView): { sellable: Set<string>; dust: Set<string> } {
		const { config, store } = this.#deps;
		const quotes = this.#freshQuotes(view);
		const prices = new Map([...view.lastPrices].filter(([id]) => quotes.has(id)));
		const onTheirWay = new Set(
			store
				.getOrdersByStatus(["planned", ...UNRESOLVED_STATUSES])
				.filter(isFlattenOrder)
				.map(({ instrumentId }) => instrumentId),
		);
		const sellable = new Set<string>();
		const dust = new Set<string>();
		for (const [id, position] of view.snapshot.positions) {
			if (!view.instruments.has(id) || onTheirWay.has(id)) {
				continue;
			}
			const { instruments } = view;
			const { slippageRate } = config.paper;
			if (isDust(id, position, { instruments, quotes: new Map(), prices, slippageRate })) {
				dust.add(id);
			} else if (
				quotes.has(id) &&
				!isDust(id, position, { instruments, quotes, prices, slippageRate })
			) {
				sellable.add(id);
			}
		}
		return { sellable, dust };
	}

	#freshQuotes({ quotes }: AccountView): Map<string, Quote> {
		const { config, clock } = this.#deps;
		return new Map(
			[...quotes].filter(([, quote]) =>
				isFreshQuote(quote, clock.now(), config.risk.maxQuoteAgeMs),
			),
		);
	}

	/** A failure must not keep the rest of the tick from reducing positions. The next tick retries. */
	async #tryCancelOpeningOrders(): Promise<void> {
		try {
			await this.cancelOpeningOrders();
		} catch (error) {
			this.#record("cancel-opening-orders-failed", { error: String(error) });
		}
	}

	#checkDrawdown({ snapshot, quotes }: AccountView): void {
		const { config, store, clock, enforceDrawdownLimit = true } = this.#deps;
		const freshPrices = new Map(
			[...quotes.values()].flatMap((quote) =>
				canSetPrice(quote, clock.now(), config.risk)
					? [[quote.instrumentId, midPrice(quote)] as const]
					: [],
			),
		);
		const previous = store.getDrawdown();
		const drawdown = markDrawdown(
			previous,
			readEquity(snapshot, freshPrices, previous?.quotedPrices ?? {}),
			config.risk.maxDrawdown,
		);
		store.setDrawdown(drawdown);
		if (!drawdown?.limitHit) {
			return;
		}
		if (!previous?.limitHit) {
			this.#record("drawdown-limit-hit", { ...drawdown });
		}
		if (enforceDrawdownLimit && !store.getKillSwitch().engaged) {
			this.engageKillSwitch("drawdown-limit");
		}
	}

	async #decide(): Promise<void> {
		const { config, strategy, store, clock, decisionDelayMs = 0 } = this.#deps;
		const createdAt = clock.now();
		const candleOpenTime = lastClosedOpenTime(createdAt - decisionDelayMs, strategy.interval);
		const lastDecisionTime = store.getLastDecisionTime();
		if (
			lastDecisionTime !== null &&
			candleOpenTime <= lastClosedOpenTime(lastDecisionTime - decisionDelayMs, strategy.interval)
		) {
			return;
		}
		const lengthMs = intervalMs(strategy.interval);
		const closeTime = candleOpenTime + lengthMs;
		if (createdAt < closeTime + (config.execution.earliestDecisionMs ?? 0)) {
			return;
		}
		const isWaiting = createdAt < closeTime + config.execution.missingCandleGraceMs;
		const cycleId = `${strategy.id}@${strategy.version}:${candleOpenTime}`;
		const {
			instrumentIds: universe,
			entrants,
			reselected,
			event,
			reselectionError,
		} = await this.#prepareUniverse(closeTime);
		if (isWaiting && reselectionError !== undefined) {
			this.#recordPostponed(candleOpenTime, { missing: [], reselectionError });
			return;
		}
		if (!universe) {
			this.#saveIdleCycle({ id: cycleId, candleOpenTime, createdAt });
			this.#recordDecisionEvent(candleOpenTime, event);
			return;
		}
		const binding: StrategyBinding = {
			strategyId: strategy.id,
			version: strategy.version,
			parameterHash: await hashJson([strategy.interval, strategy.parameters]),
		};
		const previous = this.#loadStrategyState(binding);
		const lastCandleTimes = new Map(Object.entries(previous?.lastCandleTimes ?? {}));
		const candleCount = (instrumentId: string) => {
			const lastCandleTime = lastCandleTimes.get(instrumentId);
			return lastCandleTime === undefined
				? strategy.history.withoutState
				: strategy.history.withState + (candleOpenTime - lastCandleTime) / lengthMs - 1;
		};
		const { candles, missing, errors } = await this.#loadCandles(
			universe,
			candleOpenTime,
			candleCount,
		);
		const failures = errors.size > 0 && { errors: Object.fromEntries(errors) };
		const view = await this.#loadView(universe);
		const late = this.#findLateData(universe, missing, view);
		if (isWaiting && late.missing.length + late.withoutFreshQuote.length > 0) {
			this.#recordPostponed(candleOpenTime, {
				...late,
				...failures,
			});
			return;
		}
		if (missing.length > universe.length / 2) {
			this.#recordPostponed(candleOpenTime, {
				missing: [...missing],
				...failures,
			});
			if (!reselected) {
				this.#recordDecisionEvent(candleOpenTime, event);
			}
			return;
		}
		const frozen = new Set(missing);
		const decision = strategy.decide({
			candleOpenTime,
			universe,
			candles,
			state: previous?.state ?? null,
		});
		const delisted = new Set(store.getDelisted());
		const targets = new Map(
			[...decision.targets].filter(([id]) => !frozen.has(id) && !delisted.has(id)),
		);
		assertValidTargets(strategy, universe, targets);
		const longModelCounts =
			decision.longModelCounts &&
			new Map([...decision.longModelCounts].filter(([id]) => !delisted.has(id)));
		if (longModelCounts) {
			assertValidLongModelCounts(strategy, universe, longModelCounts, targets);
		}
		await this.#planCycle(
			{
				id: cycleId,
				kind: "rebalance",
				candleOpenTime,
				targets: Object.fromEntries(targets),
				createdAt,
			},
			{
				minTradeWeight: config.execution.minTradeWeight,
				driftBand: config.execution.driftBand,
				frozen,
				longModelCounts,
				entrants,
				candleErrors: errors,
			},
			view,
			{
				universe: reselected,
				strategyState: {
					...binding,
					lastCandleTimes: Object.fromEntries(
						universe.flatMap((id) => {
							const time = candles.has(id) ? candleOpenTime : lastCandleTimes.get(id);
							return time === undefined ? [] : [[id, time]];
						}),
					),
					state: decision.state,
				},
			},
		);
		this.#recordDecisionEvent(candleOpenTime, event);
		await this.#executePlannedOrders();
	}

	/** A failed request or an invalid series counts as a missing candle of that instrument alone. */
	async #loadCandles(
		universe: ReadonlyArray<string>,
		candleOpenTime: number,
		candleCount: (instrumentId: string) => number,
	): Promise<DecisionCandles> {
		const { strategy, marketData } = this.#deps;
		const errors = new Map<string, string>();
		const allCandles = await Promise.all(
			universe.map(async (instrumentId): Promise<[string, ReadonlyArray<Candle>]> => {
				try {
					const series = await marketData.getCandles({
						instrumentId,
						interval: strategy.interval,
						lastOpenTime: candleOpenTime,
						count: candleCount(instrumentId),
					});
					assertValidCandles(
						instrumentId,
						series,
						candleCount(instrumentId),
						intervalMs(strategy.interval),
					);
					return [instrumentId, series];
				} catch (error) {
					errors.set(instrumentId, String(error));
					return [instrumentId, []];
				}
			}),
		);
		const candles = new Map(
			allCandles.filter(([, series]) => series.at(-1)?.openTime === candleOpenTime),
		);
		return { candles, missing: universe.filter((id) => !candles.has(id)), errors };
	}

	/**
	 * What a decision should wait for. An instrument that is not live is left out, because its data
	 * will not arrive. Held instruments outside the universe need only a quote. A quote above the
	 * maximum spread counts as not fresh.
	 */
	#findLateData(
		universe: ReadonlyArray<string>,
		missing: ReadonlyArray<string>,
		{ snapshot, instruments, quotes }: AccountView,
	): { missing: Array<string>; withoutFreshQuote: Array<string> } {
		const { config, clock } = this.#deps;
		const isLive = (id: string) => instruments.get(id)?.isLive !== false;
		const hasFreshQuote = (id: string) => canSetPrice(quotes.get(id), clock.now(), config.risk);
		return {
			missing: missing.filter(isLive),
			withoutFreshQuote: [...new Set([...universe, ...snapshot.positions.keys()])].filter(
				(id) => isLive(id) && !hasFreshQuote(id),
			),
		};
	}

	/**
	 * Reselects a monthly universe when `closeTime`, the close of the candle to decide on, is in a
	 * newer month than the stored one. A failure keeps the stored universe, so the next cycle retries.
	 */
	async #prepareUniverse(closeTime: number): Promise<DecisionUniverse> {
		const { strategy, store, universeSource } = this.#deps;
		const { universe } = strategy;
		const unchanged = { instrumentIds: this.getUniverse(), entrants: new Set<string>() };
		if (universe.kind === "fixed" || !universeSource) {
			return unchanged;
		}
		const monthStart = utcMonthStart(closeTime);
		const previous = store.getUniverse();
		if (previous && previous.monthStart >= monthStart) {
			return unchanged;
		}
		try {
			if (this.#unsavedReselection?.universe.monthStart !== monthStart) {
				this.#unsavedReselection = null;
			}
			this.#unsavedReselection ??= await reselectUniverse({
				source: universeSource,
				rule: universe.rule,
				monthStart,
				previous,
				delisted: new Set(store.getDelisted()),
			});
			const { universe: reselected, unavailable } = this.#unsavedReselection;
			const { instrumentIds } = reselected;
			const old = previous?.instrumentIds ?? [];
			const added = instrumentIds.filter((id) => !old.includes(id));
			const dropped = old.filter((id) => !instrumentIds.includes(id));
			return {
				instrumentIds,
				entrants: new Set(added),
				reselected,
				event: {
					type: "universe-reselected",
					data: {
						monthStart,
						universe: instrumentIds,
						added,
						dropped,
						unavailable: [...unavailable],
					},
				},
			};
		} catch (error) {
			const reselectionError = String(error);
			return {
				...unchanged,
				instrumentIds: previous && unchanged.instrumentIds,
				event: { type: "reselection-failed", data: { monthStart, error: reselectionError } },
				reselectionError,
			};
		}
	}

	/** Marks a candle as decided without any order, because there is no universe to decide on. */
	#saveIdleCycle(cycle: Pick<CycleRecord, "id" | "candleOpenTime" | "createdAt">): void {
		const { store } = this.#deps;
		const dust = store.getLatestCycle()?.dust ?? [];
		store.saveCycle({ cycle: { ...cycle, kind: "rebalance", targets: {}, dust }, orders: [] });
	}

	#withoutDelisted(instrumentIds: ReadonlyArray<string>): Array<string> {
		const delisted = new Set(this.#deps.store.getDelisted());
		return instrumentIds.filter((id) => !delisted.has(id));
	}

	/** Null when there is no state, or when another strategy, version or configuration wrote it. */
	#loadStrategyState(binding: StrategyBinding): StrategyStateRecord | null {
		const record = this.#deps.store.getStrategyState();
		const isUsable =
			record?.strategyId === binding.strategyId &&
			record.version === binding.version &&
			record.parameterHash === binding.parameterHash;
		return isUsable ? record : null;
	}

	async #planCycle(
		cycleToPlan: Omit<CycleRecord, "dust">,
		planning: CyclePlanning,
		view: AccountView,
		saved: Pick<CycleSave, "strategyState" | "universe">,
	): Promise<void> {
		const { config, store, clock } = this.#deps;
		const { longModelCounts, entrants, candleErrors, ...limits } = planning;
		const targets = new Map(Object.entries(cycleToPlan.targets));
		const executedCounts: ExecutedCounts = Object.fromEntries(
			Object.entries(store.getExecutedCounts()).filter(([id]) => !entrants.has(id)),
		);
		const uncertain = new Set(
			store.getOrdersByStatus(UNRESOLVED_STATUSES).map((order) => order.instrumentId),
		);
		const freshQuotes = [...view.quotes.values()].filter((quote) =>
			isFreshQuote(quote, clock.now(), config.risk.maxQuoteAgeMs),
		);
		const pending = longModelCounts
			? findPendingChanges(longModelCounts, executedCounts)
			: new Set<string>();
		const plan = planTrades({
			targets,
			snapshot: view.snapshot,
			instruments: view.instruments,
			prices: view.lastPrices,
			quotes: view.quotes,
			maxSpread: config.risk.maxSpread,
			executable: new Set(freshQuotes.map((quote) => quote.instrumentId)),
			feeRate: config.paper.feeRate,
			slippageRate: config.paper.slippageRate,
			cashBuffer: config.execution.cashBuffer,
			pending,
			...limits,
		});
		const knownDust = new Set(store.getLatestCycle()?.dust);
		const frozenDust = [...knownDust].filter((id) => planning.frozen.has(id));
		const cycle: CycleRecord = { ...cycleToPlan, dust: [...plan.dust, ...frozenDust] };
		const isFlattenCycle = cycle.kind === "flatten";
		const plannedOrders = await Promise.all(
			plan.trades.map(async (trade): Promise<OrderRecord> => ({
				clientOrderId: await createClientOrderId([
					config.id,
					cycle.id,
					trade.instrumentId,
					trade.reduceOnly ? "reduce" : "open",
				]),
				cycleId: cycle.id,
				instrumentId: trade.instrumentId,
				side: trade.side,
				quantity: trade.quantity.toString(),
				reduceOnly: trade.reduceOnly,
				status: "planned",
				reason: null,
				filledQuantity: "0",
				averagePrice: null,
				fee: "0",
				...(longModelCounts &&
					trade.reachesTarget &&
					(isFlattenCycle || !uncertain.has(trade.instrumentId)) && {
						executedCount: longModelCounts.get(trade.instrumentId) ?? 0,
					}),
				createdAt: cycle.createdAt,
				updatedAt: cycle.createdAt,
			})),
		);
		const waitsForFlatten = !isFlattenCycle && store.getKillSwitch().flatten !== undefined;
		const orders = waitsForFlatten ? [] : plannedOrders;
		const superseded = (waitsForFlatten ? [] : store.getOrdersByStatus(["planned"]))
			.filter((order) => !isFlattenCycle || !isFlattenOrder(order))
			.map((order) => this.#withChanges(order, { status: "expired", reason: "superseded" }));
		const isOnTarget = (id: string) =>
			plan.onTarget.has(id) ||
			(!planning.frozen.has(id) && !targets.has(id) && !view.snapshot.positions.has(id));
		store.saveCycle({
			cycle,
			orders: [...superseded, ...orders],
			...saved,
			executedCounts:
				longModelCounts &&
				countsAfterPlanning({ longModelCounts, executedCounts, isOnTarget, uncertain }),
		});
		for (const order of superseded) {
			this.#recordOrderUpdate(order);
		}
		this.#record("cycle-planned", {
			cycleId: cycle.id,
			targets: cycle.targets,
			orderCount: orders.length,
			changesBelowMinimum: [...plan.belowMinimum].filter((id) => pending.has(id)),
		});
		for (const instrumentId of isFlattenCycle ? [] : planning.frozen) {
			const error = candleErrors.get(instrumentId);
			this.#record("instrument-frozen", {
				cycleId: cycle.id,
				instrumentId,
				...(error !== undefined && { error }),
			});
		}
		for (const instrumentId of [...plan.dust].filter((id) => !knownDust.has(id))) {
			const quantity = view.snapshot.positions.get(instrumentId)?.toString() ?? "0";
			this.#record("dust-found", { cycleId: cycle.id, instrumentId, quantity });
		}
	}

	async #executePlannedOrders(): Promise<void> {
		const { config, store, clock, exchange } = this.#deps;
		for (const order of store.getOrdersByStatus(["planned"])) {
			const isOutdated = clock.now() - order.createdAt > config.execution.planTtlMs;
			if (isOutdated && !isFlattenOrder(order)) {
				this.#updateOrder(order, { status: "expired", reason: "plan-ttl" });
				continue;
			}
			const view = await this.#loadView();
			if (isFlattenOrder(order) && !this.#freshQuotes(view).has(order.instrumentId)) {
				continue;
			}
			const quantity = new Decimal(order.quantity);
			const verdict = evaluateOrder(
				{
					instrumentId: order.instrumentId,
					side: order.side,
					quantity,
					reduceOnly: order.reduceOnly,
				},
				{
					limits: config.risk,
					snapshot: view.snapshot,
					instruments: view.instruments,
					quotes: view.quotes,
					lastPrices: view.lastPrices,
					now: clock.now(),
					killSwitchEngaged: store.getKillSwitch().engaged,
					dailyLossLimitHit: view.riskDay.lossLimitHit,
					hasUnresolvedOrders: store.getOrdersByStatus(UNRESOLVED_STATUSES).length > 0,
				},
			);
			if (!verdict.approved) {
				if (!verdict.retryable) {
					this.#updateOrder(order, { status: "blocked", reason: verdict.reason });
				}
				continue;
			}
			const submitting = this.#updateOrder(order, { status: "submitting" });
			try {
				const report = await exchange.submitOrder({
					clientOrderId: order.clientOrderId,
					instrumentId: order.instrumentId,
					side: order.side,
					quantity,
					reduceOnly: verdict.reducing,
				});
				this.#applyReport(submitting, report);
			} catch (error) {
				this.#updateOrder(submitting, {
					status: error instanceof OrderNotSentError ? "planned" : "unknown",
					reason: String(error),
				});
			}
		}
	}

	/** Never resubmits. An order whose fate is unclear is only ever looked up. */
	async #reconcileOrders(): Promise<void> {
		const { config, store, clock, exchange } = this.#deps;
		for (const order of store.getOrdersByStatus(UNRESOLVED_STATUSES)) {
			const report = await exchange.getOrder(order.instrumentId, order.clientOrderId);
			if (report) {
				this.#applyReport(order, report);
			} else if (clock.now() - order.updatedAt > config.execution.unknownOrderGraceMs) {
				this.#updateOrder(order, { status: "rejected", reason: "not-found-on-exchange" });
			}
		}
	}

	/** Reads the account from the exchange, and records its equity and the newest prices. */
	async #loadView(universe: ReadonlyArray<string> = this.getUniverse()): Promise<AccountView> {
		const { config, marketData, exchange, store, clock } = this.#deps;
		const snapshot = await exchange.getSnapshot();
		const instrumentIds = [...new Set([...universe, ...snapshot.positions.keys()])];
		const [instruments, allQuotes] = await Promise.all([
			marketData.getInstruments(instrumentIds),
			marketData.getQuotes(instrumentIds),
		]);
		const quotes = allQuotes.filter(isValidQuote);
		const storedPrices = store.getLastPrices();
		const lastPrices: LastPrices = {
			...Object.fromEntries(
				Object.entries(storedPrices).filter(([id]) => instrumentIds.includes(id)),
			),
			...Object.fromEntries(
				quotes
					.filter((quote) => isWithinMaxSpread(quote, config.risk.maxSpread))
					.map((quote) => [
						quote.instrumentId,
						{ price: midPrice(quote).toString(), timestamp: quote.timestamp },
					]),
			),
		};
		store.setLastPrices(lastPrices);
		const previous = store.getRiskDay();
		const riskDay = markRiskDay(
			previous,
			utcDay(clock.now()),
			snapshot.equity,
			config.risk.maxDailyLoss,
		);
		store.setRiskDay(riskDay);
		const wasHit = previous?.day === riskDay.day && previous.lossLimitHit;
		if (riskDay.lossLimitHit && !wasHit) {
			this.#record("daily-loss-limit-hit", { ...riskDay });
		}
		return {
			snapshot,
			instruments: new Map(instruments.map((instrument) => [instrument.id, instrument])),
			quotes: new Map(quotes.map((quote) => [quote.instrumentId, quote])),
			lastPrices: new Map(
				Object.entries(lastPrices).map(([id, { price }]) => [id, new Decimal(price)]),
			),
			riskDay,
		};
	}

	#applyReport(order: OrderRecord, report: OrderReport): void {
		const filledQuantity = report.filledQuantity.toString();
		if (order.status === report.status && order.filledQuantity === filledQuantity) {
			return;
		}
		this.#updateOrder(order, {
			status: report.status,
			reason: report.reason,
			filledQuantity,
			averagePrice: report.averagePrice?.toString() ?? null,
			fee: report.fee.toString(),
		});
	}

	#updateOrder(order: OrderRecord, changes: Partial<OrderRecord>): OrderRecord {
		const updated = this.#withChanges(order, changes);
		this.#deps.store.saveOrder(updated, this.#countsAfterFill(updated));
		this.#recordOrderUpdate(updated);
		return updated;
	}

	/**
	 * An order of an earlier cycle must not replace a count set by a later cycle, except a sale of a
	 * flatten, because nothing is held after it.
	 */
	#countsAfterFill(order: OrderRecord): ExecutedCounts | undefined {
		const { store } = this.#deps;
		if (
			order.executedCount === undefined ||
			order.status !== "filled" ||
			new Decimal(order.filledQuantity).lt(order.quantity) ||
			(!isFlattenOrder(order) && order.cycleId !== store.getLatestCycle()?.id)
		) {
			return undefined;
		}
		return { ...store.getExecutedCounts(), [order.instrumentId]: order.executedCount };
	}

	#withChanges(order: OrderRecord, changes: Partial<OrderRecord>): OrderRecord {
		return { ...order, ...changes, updatedAt: this.#deps.clock.now() };
	}

	#recordOrderUpdate(order: OrderRecord): void {
		this.#record("order-updated", {
			clientOrderId: order.clientOrderId,
			cycleId: order.cycleId,
			instrumentId: order.instrumentId,
			side: order.side,
			quantity: order.quantity,
			status: order.status,
			reason: order.reason,
			filledQuantity: order.filledQuantity,
			averagePrice: order.averagePrice,
			fee: order.fee,
		});
	}

	/** Records an event of each type only once per decision, however many ticks repeat it. */
	#recordDecisionEvent(
		candleOpenTime: number,
		event: Pick<AccountEvent, "type" | "data"> | undefined,
	): void {
		const { store, clock } = this.#deps;
		if (event) {
			store.appendDecisionEvent(candleOpenTime, { time: clock.now(), ...event });
		}
	}

	#recordPostponed(candleOpenTime: number, reasons: Record<string, JsonValue>): void {
		this.#recordDecisionEvent(candleOpenTime, {
			type: "decision-postponed",
			data: { candleOpenTime, ...reasons },
		});
	}

	#record(type: string, data: Record<string, JsonValue>): void {
		this.#deps.store.appendEvent({ time: this.#deps.clock.now(), type, data });
	}
}

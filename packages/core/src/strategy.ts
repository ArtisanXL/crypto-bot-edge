import type { Candle } from "./market.ts";
import type { CandleInterval } from "./time.ts";
import type { UniverseDeclaration } from "./universe.ts";

export type JsonValue =
	| string
	| number
	| boolean
	| null
	| Array<JsonValue>
	| { [key: string]: JsonValue };

export interface StrategyInput {
	/** Open time (UTC epoch ms) of the newest closed candle, the one being decided on. */
	candleOpenTime: number;
	/**
	 * Ids of all instruments that the strategy may hold now, frozen ones included and delisted ones
	 * left out. An instrument that left and enters again must start without its old state.
	 */
	universe: ReadonlyArray<string>;
	/**
	 * Closed candles by instrument id, oldest first. An instrument that the state covers has
	 * `history.withState` candles, plus one for each interval since the newest candle that its
	 * state includes, so that missed candles can be replayed. Any other has `history.withoutState`.
	 * It has fewer when fewer exist, and intervals without a candle are left out. A frozen instrument has no entry. Its target is ignored, and its state must be kept.
	 */
	candles: ReadonlyMap<string, ReadonlyArray<Candle>>;
	/**
	 * Value returned by the previous decision, or null without one. Null also after a change of
	 * the strategy's id, version, interval or parameters.
	 */
	state: JsonValue;
}

export interface StrategyDecision {
	/**
	 * Target weight by instrument id, as a fraction of equity. Negative is short.
	 * Instruments that are left out have a target of zero.
	 */
	targets: ReadonlyMap<string, number>;
	/**
	 * Number of long trend models by instrument id, 0 when left out. A change in it
	 * ignores the drift band, but not the smallest trade weight. Leave undefined for a strategy without models.
	 */
	longModelCounts?: ReadonlyMap<string, number>;
	state: JsonValue;
}

/** Numbers of available closed candles, not of calendar days. Both are at least 1. */
export interface CandleHistory {
	/** Enough to decide one candle for an instrument that the state covers. */
	withState: number;
	/** Enough to rebuild the state of an instrument from candles alone. */
	withoutState: number;
}

/** Must be deterministic: the same input always gives the same decision. */
export interface Strategy {
	readonly id: string;
	/** Change this whenever the same input could give a different decision. */
	readonly version: string;
	/** Everything configurable that can change a decision, apart from interval and universe. */
	readonly parameters: JsonValue;
	readonly interval: CandleInterval;
	readonly universe: UniverseDeclaration;
	readonly history: CandleHistory;
	decide(input: StrategyInput): StrategyDecision;
}

/** Throws when a decision contains an instrument or weight that must not be traded. */
export function assertValidTargets(
	strategy: Strategy,
	universe: ReadonlyArray<string>,
	targets: ReadonlyMap<string, number>,
): void {
	for (const [instrumentId, weight] of targets) {
		if (!universe.includes(instrumentId)) {
			throw new Error(`Strategy ${strategy.id} targeted ${instrumentId}, outside its universe`);
		}
		if (!Number.isFinite(weight)) {
			throw new TypeError(`Strategy ${strategy.id} returned an invalid weight for ${instrumentId}`);
		}
	}
}

/** Throws when a count cannot be stored, or when an instrument has a target but no count. */
export function assertValidLongModelCounts(
	strategy: Strategy,
	universe: ReadonlyArray<string>,
	counts: ReadonlyMap<string, number>,
	targets: ReadonlyMap<string, number>,
): void {
	for (const [instrumentId, count] of counts) {
		if (!universe.includes(instrumentId) || !Number.isSafeInteger(count) || count < 0) {
			throw new Error(
				`Strategy ${strategy.id} returned an invalid long-model count for ${instrumentId}`,
			);
		}
	}
	for (const [instrumentId, weight] of targets) {
		if (weight !== 0 && !counts.has(instrumentId)) {
			throw new Error(`Strategy ${strategy.id} returned no long-model count for ${instrumentId}`);
		}
	}
}

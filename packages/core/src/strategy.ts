import type { Candle } from "./market.ts";
import type { CandleInterval } from "./time.ts";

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
	/** Ids of all instruments that the strategy may hold, frozen ones included. */
	universe: ReadonlyArray<string>;
	/**
	 * Closed candles by instrument id, oldest first, exactly `lookback` per instrument.
	 * A frozen instrument has no entry. Its target is ignored, and its state must be kept.
	 */
	candles: ReadonlyMap<string, ReadonlyArray<Candle>>;
	/** Value returned by the previous decision, or null on the first one. */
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

/** Must be deterministic: the same input always gives the same decision. */
export interface Strategy {
	readonly id: string;
	/** Change this whenever the same input could give a different decision. */
	readonly version: string;
	readonly interval: CandleInterval;
	readonly universe: ReadonlyArray<string>;
	/** Number of closed candles needed for a decision. */
	readonly lookback: number;
	decide(input: StrategyInput): StrategyDecision;
}

/** Throws when a decision contains an instrument or weight that must not be traded. */
export function assertValidTargets(strategy: Strategy, targets: ReadonlyMap<string, number>): void {
	for (const [instrumentId, weight] of targets) {
		if (!strategy.universe.includes(instrumentId)) {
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
	counts: ReadonlyMap<string, number>,
	targets: ReadonlyMap<string, number>,
): void {
	for (const [instrumentId, count] of counts) {
		if (!strategy.universe.includes(instrumentId) || !Number.isSafeInteger(count) || count < 0) {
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

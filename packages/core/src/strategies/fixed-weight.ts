import type { Strategy } from "../strategy.ts";
import type { CandleInterval } from "../time.ts";

export interface FixedWeightParams {
	interval: CandleInterval;
	/** Constant target weight by instrument id, as a fraction of equity. */
	weights: Readonly<Record<string, number>>;
}

/** Holds constant weights. A placeholder and benchmark with no market view. */
export function createFixedWeightStrategy(params: FixedWeightParams): Strategy {
	const targets = new Map(Object.entries(params.weights));
	return {
		id: "fixed-weight",
		version: "1",
		parameters: { weights: { ...params.weights } },
		interval: params.interval,
		universe: { kind: "fixed", instrumentIds: [...targets.keys()] },
		history: { withState: 1, withoutState: 1 },
		decide: () => ({ targets, state: null }),
	};
}

import type { Strategy, TradingAccountConfig } from "@crypto-bot-edge/core";
import {
	createTrendBasketStrategy,
	createVolatilityBasketStrategy,
	Decimal,
} from "@crypto-bot-edge/core";
import { z } from "zod";
import type { Dataset } from "./dataset.ts";
import { BITCOIN, selectFirstUniverse } from "./dataset.ts";

/** Lookback of the baseline with a single trend model, in available daily closes. */
const SINGLE_LOOKBACK = 20;

/** A different strategy to compare the primary variant with. */
export interface Baseline {
	baseline: "hold-bitcoin" | "hold-basket" | "volatility-basket" | "single-model";
	/** The instruments held, or null when the universe is reselected monthly like the primary's. */
	fixedUniverse: ReadonlyArray<string> | null;
	strategy: Strategy;
	/** Its strategy section is that of the primary and is not used. */
	config: TradingAccountConfig;
}

/** First and newest close by instrument id, or null while there has been none. */
const buyAndHoldStateSchema = z.record(
	z.string(),
	z.strictObject({ entryClose: z.number().nullable(), close: z.number().nullable() }),
);

/**
 * Buys the instruments in equal parts and never resizes them, in an account with an unlimited
 * drift band. The part of an instrument that cannot be bought yet, or that was delisted, stays
 * reserved for it, so its target follows relative prices. Each position counts as one long model,
 * because only a pending change ignores the band and makes the first buy. A buy that comes later
 * than the others can be scaled down to the cash that is left, and is then adjusted again.
 */
function createBuyAndHoldStrategy(instrumentIds: ReadonlyArray<string>): Strategy {
	return {
		id: "buy-and-hold",
		version: "1",
		parameters: null,
		interval: "1d",
		universe: { kind: "fixed", instrumentIds },
		history: { withState: 1, withoutState: 1 },
		decide: ({ candles, state }) => {
			const previous = buyAndHoldStateSchema.parse(state ?? {});
			const holdings = instrumentIds.map((id) => {
				const close = candles.get(id)?.at(-1)?.close ?? previous[id]?.close ?? null;
				return { id, entryClose: previous[id]?.entryClose ?? close, close };
			});
			const growth = new Map(
				holdings.map(({ id, entryClose, close }) => [
					id,
					entryClose === null || close === null ? 1 : close / entryClose,
				]),
			);
			const total = [...growth.values()].reduce((sum, value) => sum + value, 0);
			return {
				targets: new Map([...growth].map(([id, value]) => [id, value / total])),
				longModelCounts: new Map(instrumentIds.map((id) => [id, 1])),
				state: Object.fromEntries(
					holdings.map(({ id, entryClose, close }) => [id, { entryClose, close }]),
				),
			};
		},
	};
}

/**
 * The baselines of a run from `from`, UTC epoch ms at 00:00 UTC. Costs and execution settings are
 * those of `primaryConfig`, but no baseline has a daily loss limit. One that only holds also has no
 * position limits and no drift band to leave.
 */
export function createBaselines(
	dataset: Dataset,
	primaryConfig: TradingAccountConfig,
	from: number,
): Array<Baseline> {
	if (!dataset.instruments.some(({ id }) => id === BITCOIN)) {
		throw new Error(`The baselines need ${BITCOIN} in the dataset`);
	}
	const { risk, execution } = primaryConfig;
	const unlimited = new Decimal(1);
	const tradingConfig = { ...primaryConfig, risk: { ...risk, maxDailyLoss: unlimited } };
	const holdingConfig = {
		...primaryConfig,
		risk: {
			...risk,
			maxPositionWeight: unlimited,
			maxGrossExposure: unlimited,
			maxDailyLoss: unlimited,
			maxUnpricedWeight: unlimited,
		},
		execution: { ...execution, driftBand: new Decimal(Infinity) },
	};
	const hold = (instrumentIds: ReadonlyArray<string>) => ({
		fixedUniverse: instrumentIds,
		strategy: createBuyAndHoldStrategy(instrumentIds),
		config: holdingConfig,
	});
	return [
		{ baseline: "hold-bitcoin", ...hold([BITCOIN]) },
		{ baseline: "hold-basket", ...hold(selectFirstUniverse(dataset, from)) },
		{
			baseline: "volatility-basket",
			fixedUniverse: null,
			strategy: createVolatilityBasketStrategy(),
			config: tradingConfig,
		},
		{
			baseline: "single-model",
			fixedUniverse: null,
			strategy: createTrendBasketStrategy({ lookbacks: [SINGLE_LOOKBACK] }),
			config: tradingConfig,
		},
	];
}

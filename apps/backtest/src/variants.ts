import type { Strategy } from "@crypto-bot-edge/core";
import { createTrendBasketStrategy, TREND_BASKET_LOOKBACKS } from "@crypto-bot-edge/core";
import type { Dataset } from "./dataset.ts";
import { selectFirstUniverse } from "./dataset.ts";
import type { Registration } from "./registration.ts";

/** Shortest lookback of the variant with long lookbacks, in days. */
const MIN_LONG_LOOKBACK = 20;

/** What a variant may change. Everything else is the same in all variants. */
export interface VariantSettings {
	/** Window of each trend model, in available daily closes. */
	lookbacks: ReadonlyArray<number>;
	/** From the highest to the lowest volume, or null when the universe is reselected monthly. */
	fixedUniverse: ReadonlyArray<string> | null;
	/** Smallest order value for every instrument, in USDT. */
	orderMinimum: string;
}

export interface Variant extends VariantSettings {
	variant: "primary" | "long-lookbacks" | "fixed-universe" | "no-order-minimum";
	strategy: Strategy;
}

function createVariant(
	variant: Variant["variant"],
	registration: Registration,
	changes: Partial<VariantSettings> = {},
): Variant {
	const settings: VariantSettings = {
		lookbacks: TREND_BASKET_LOOKBACKS,
		fixedUniverse: null,
		orderMinimum: registration.orderMinimum.value,
		...changes,
	};
	const { lookbacks, fixedUniverse } = settings;
	const strategy = createTrendBasketStrategy({
		lookbacks,
		...(fixedUniverse && { universe: { kind: "fixed", instrumentIds: fixedUniverse } }),
	});
	return { variant, ...settings, strategy };
}

/** The only variant that decides the outcome. */
export function createPrimaryVariant(registration: Registration): Variant {
	return createVariant("primary", registration);
}

/**
 * Keeps the universe that the monthly rule selects for the month of `from`, UTC epoch ms, so it
 * starts with the same coins as the primary. The slot of a delisted coin stays empty.
 */
export function createFixedUniverseVariant(
	dataset: Dataset,
	registration: Registration,
	from: number,
): Variant {
	const fixedUniverse = selectFirstUniverse(dataset, from);
	return createVariant("fixed-universe", registration, { fixedUniverse });
}

/** Each differs from the primary in one setting. None of them affects the outcome. */
export function createInformationalVariants(
	dataset: Dataset,
	registration: Registration,
	from: number,
): Array<Variant> {
	return [
		createVariant("long-lookbacks", registration, {
			lookbacks: TREND_BASKET_LOOKBACKS.filter((days) => days >= MIN_LONG_LOOKBACK),
		}),
		createFixedUniverseVariant(dataset, registration, from),
		createVariant("no-order-minimum", registration, { orderMinimum: "0" }),
	];
}

/**
 * The first of these variants with each different strategy rule. The order minimum is a setting of
 * the account and not of the strategy, so a variant that changes only that is left out.
 */
export function selectDistinctVariants<T extends VariantSettings>(
	variants: ReadonlyArray<T>,
): Array<T> {
	const ruleOf = ({ lookbacks, fixedUniverse }: T) => JSON.stringify([lookbacks, fixedUniverse]);
	const rules = variants.map(ruleOf);
	return variants.filter((variant, index) => rules.indexOf(ruleOf(variant)) === index);
}

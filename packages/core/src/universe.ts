import type { MarketType } from "./market.ts";
import { DAY_MS } from "./time.ts";
import type { ExclusionList } from "./universe-exclusions.ts";
import { UNIVERSE_EXCLUSIONS } from "./universe-exclusions.ts";

export interface DailyQuoteVolume {
	/** UTC epoch ms at 00:00 UTC, inclusive. */
	openTime: number;
	/** Traded value of the day, in the quote asset. */
	quoteVolume: number;
}

export interface UniverseCandidate {
	instrumentId: string;
	marketType: MarketType;
	baseAsset: string;
	quoteAsset: string;
	/** Start of the first UTC day with trades, epoch ms. */
	listedAt: number;
	dailyQuoteVolumes: ReadonlyArray<DailyQuoteVolume>;
}

export interface UniverseRule {
	/** Largest number of instruments in the universe. */
	size: number;
	quoteAsset: string;
	/** Whole days between the listing and the month start. */
	minListedDays: number;
	/** Number of days before the month start that the median covers. */
	volumeDays: number;
	/** The median daily quote volume must be above this value, in the quote asset. */
	medianVolumeAbove: number;
	exclusions: ExclusionList;
}

export const TREND_BASKET_UNIVERSE_RULE: UniverseRule = {
	size: 12,
	quoteAsset: "USDT",
	minListedDays: 365,
	volumeDays: 30,
	medianVolumeAbove: 2_000_000,
	exclusions: UNIVERSE_EXCLUSIONS,
};

export type RejectionReason =
	| "not-spot"
	| "other-quote-asset"
	| "excluded-asset"
	| "listed-too-recently"
	| "volume-too-low"
	| "ranked-too-low";

export interface UniverseSelection {
	/** Instrument ids from the highest to the lowest median quote volume. */
	universe: ReadonlyArray<string>;
	/** Why each other candidate was left out, by instrument id. */
	rejected: ReadonlyMap<string, RejectionReason>;
}

function median(values: ReadonlyArray<number>): number {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = sorted.length / 2;
	const lower = sorted[Math.ceil(middle) - 1] ?? 0;
	const upper = sorted[Math.floor(middle)] ?? 0;
	return (lower + upper) / 2;
}

function medianQuoteVolume(candidate: UniverseCandidate, monthStart: number, days: number): number {
	const volumes = new Map(
		candidate.dailyQuoteVolumes.map(({ openTime, quoteVolume }) => [openTime, quoteVolume]),
	);
	const window = Array.from(
		{ length: days },
		(_, index) => volumes.get(monthStart - (index + 1) * DAY_MS) ?? 0,
	);
	if (!window.every((volume) => Number.isFinite(volume) && volume >= 0)) {
		throw new Error(`Invalid quote volume for ${candidate.instrumentId}`);
	}
	return median(window);
}

function findRejection(
	candidate: UniverseCandidate,
	monthStart: number,
	rule: UniverseRule,
): RejectionReason | null {
	if (candidate.marketType !== "spot") {
		return "not-spot";
	}
	if (candidate.quoteAsset !== rule.quoteAsset) {
		return "other-quote-asset";
	}
	if (rule.exclusions.assets.has(candidate.baseAsset)) {
		return "excluded-asset";
	}
	return monthStart - candidate.listedAt < rule.minListedDays * DAY_MS
		? "listed-too-recently"
		: null;
}

/**
 * Applies the monthly reselection rule. `monthStart` is 00:00 UTC on the first day of a month,
 * in epoch ms, and only volumes of the days before it are used. A day without a recorded volume
 * counts as a day without trades. Ties in volume are resolved by instrument id.
 */
export function selectUniverse(
	candidates: ReadonlyArray<UniverseCandidate>,
	monthStart: number,
	rule: UniverseRule,
): UniverseSelection {
	if (monthStart % DAY_MS !== 0 || new Date(monthStart).getUTCDate() !== 1) {
		throw new Error("A universe is selected at 00:00 UTC on the first day of a month");
	}
	if (new Set(candidates.map((item) => item.instrumentId)).size !== candidates.length) {
		throw new Error("Candidates must have unique instrument ids");
	}
	const rejected = new Map<string, RejectionReason>();
	const eligible: Array<{ id: string; volume: number }> = [];
	for (const candidate of candidates) {
		const id = candidate.instrumentId;
		const rejection = findRejection(candidate, monthStart, rule);
		if (rejection) {
			rejected.set(id, rejection);
		} else {
			const volume = medianQuoteVolume(candidate, monthStart, rule.volumeDays);
			if (volume > rule.medianVolumeAbove) {
				eligible.push({ id, volume });
			} else {
				rejected.set(id, "volume-too-low");
			}
		}
	}
	const ranked = eligible.toSorted((a, b) => b.volume - a.volume || (a.id < b.id ? -1 : 1));
	for (const { id } of ranked.slice(rule.size)) {
		rejected.set(id, "ranked-too-low");
	}
	return { universe: ranked.slice(0, rule.size).map(({ id }) => id), rejected };
}

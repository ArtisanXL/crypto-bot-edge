import { describe, expect, it } from "vite-plus/test";
import type { UniverseCandidate } from "../src/index.ts";
import {
	DAY_MS,
	selectUniverse,
	TREND_BASKET_UNIVERSE_RULE,
	UNIVERSE_EXCLUSIONS,
} from "../src/index.ts";

const MONTH_START = Date.UTC(2025, 2, 1);

function volumesBefore(end: number, volumes: ReadonlyArray<number>) {
	return volumes.map((quoteVolume, index) => ({
		openTime: end - (index + 1) * DAY_MS,
		quoteVolume,
	}));
}

function candidate(
	baseAsset: string,
	quoteVolume = 5_000_000,
	changes: Partial<UniverseCandidate> = {},
): UniverseCandidate {
	return {
		instrumentId: `${baseAsset}-USDT`,
		marketType: "spot",
		baseAsset,
		quoteAsset: "USDT",
		listedAt: MONTH_START - 1000 * DAY_MS,
		dailyQuoteVolumes: volumesBefore(
			MONTH_START,
			Array.from({ length: 30 }, () => quoteVolume),
		),
		...changes,
	};
}

function select(candidates: ReadonlyArray<UniverseCandidate>) {
	return selectUniverse(candidates, MONTH_START, TREND_BASKET_UNIVERSE_RULE);
}

describe("selecting the universe", () => {
	it("needs 365 days since the listing", () => {
		const { universe, rejected } = select([
			candidate("NEW", undefined, { listedAt: MONTH_START - 364 * DAY_MS }),
			candidate("OLD", undefined, { listedAt: MONTH_START - 365 * DAY_MS }),
		]);
		expect(universe).toEqual(["OLD-USDT"]);
		expect(rejected).toEqual(new Map([["NEW-USDT", "listed-too-recently"]]));
	});

	it("needs a median daily quote volume above $2M", () => {
		const { universe, rejected } = select([
			candidate("AT", 2_000_000),
			candidate("ABOVE", 2_000_001),
		]);
		expect(universe).toEqual(["ABOVE-USDT"]);
		expect(rejected).toEqual(new Map([["AT-USDT", "volume-too-low"]]));
	});

	it("uses the median of 30 days, not the mean, and counts missing days as zero", () => {
		const spike = [
			...Array.from({ length: 14 }, () => 900_000_000),
			...Array.from({ length: 16 }, () => 1_000_000),
		];
		const { universe } = select([
			candidate("SPIKE", undefined, { dailyQuoteVolumes: volumesBefore(MONTH_START, spike) }),
			candidate("GAPS", undefined, {
				dailyQuoteVolumes: volumesBefore(
					MONTH_START,
					Array.from({ length: 14 }, () => 9_000_000),
				),
			}),
			candidate("STEADY", undefined, {
				dailyQuoteVolumes: volumesBefore(
					MONTH_START,
					Array.from({ length: 30 }, (_, index) => (index < 15 ? 1_000_000 : 4_000_000)),
				),
			}),
		]);
		expect(universe).toEqual(["STEADY-USDT"]);
	});

	it("keeps the 12 with the highest volume and resolves ties by instrument id", () => {
		const larger = Array.from({ length: 11 }, (_, index) => candidate(`C${index}`, 9e6 - index));
		const { universe, rejected } = select([candidate("ZZZ"), candidate("AAA"), ...larger]);
		expect(universe).toEqual([...larger.map((item) => item.instrumentId), "AAA-USDT"]);
		expect(rejected).toEqual(new Map([["ZZZ-USDT", "ranked-too-low"]]));
	});

	it("returns fewer than 12 when fewer are eligible", () => {
		expect(select([candidate("ONE"), candidate("LOW", 1)]).universe).toEqual(["ONE-USDT"]);
		expect(select([]).universe).toEqual([]);
	});

	it("ignores data from the month start on", () => {
		const past = [candidate("A", 5_000_000), candidate("B", 4_000_000)];
		const withFuture = past.map((item) => ({
			...item,
			dailyQuoteVolumes: [
				...(item.dailyQuoteVolumes ?? []),
				...Array.from({ length: 40 }, (_, day) => ({
					openTime: MONTH_START + day * DAY_MS,
					quoteVolume: item.baseAsset === "B" ? 1e12 : 0,
				})),
			],
		}));
		expect(select(withFuture)).toEqual(select(past));
	});

	it("excludes only listed assets, not names that look alike", () => {
		const { universe, rejected } = select(
			["JUP", "SYRUP", "BTCUP", "USDC", "WBTC", "EUR"].map((asset) => candidate(asset)),
		);
		expect(universe).toEqual(["JUP-USDT", "SYRUP-USDT"]);
		expect([...rejected.values()]).toEqual(Array.from({ length: 4 }, () => "excluded-asset"));
		expect(UNIVERSE_EXCLUSIONS.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
	});

	it("excludes gold-backed tokens at any volume", () => {
		const { universe, rejected } = select([
			candidate("PAXG", 9e9),
			candidate("XAUT", 9e9),
			candidate("BTC"),
		]);
		expect(universe).toEqual(["BTC-USDT"]);
		expect(rejected).toEqual(
			new Map([
				["PAXG-USDT", "excluded-asset"],
				["XAUT-USDT", "excluded-asset"],
			]),
		);
	});

	it("takes only spot instruments quoted in USDT", () => {
		const { universe, rejected } = select([
			candidate("PERP", undefined, { marketType: "perpetual" }),
			candidate("OTHER", undefined, { quoteAsset: "BTC" }),
		]);
		expect(universe).toEqual([]);
		expect([...rejected.values()]).toEqual(["not-spot", "other-quote-asset"]);
	});

	it("excludes an asset that only its source excludes", () => {
		const { universe, rejected } = select([
			candidate("STETH", 9e9, { sourceExclusion: "staked" }),
			candidate("BTC"),
		]);
		expect(universe).toEqual(["BTC-USDT"]);
		expect(rejected).toEqual(new Map([["STETH-USDT", "excluded-asset"]]));
	});

	it("needs volumes only of candidates that pass the other rules", () => {
		const { dailyQuoteVolumes: _volumes, ...withoutVolumes } = candidate("A");
		expect(select([{ ...withoutVolumes, baseAsset: "USDC" }]).rejected).toEqual(
			new Map([["A-USDT", "excluded-asset"]]),
		);
		expect(() => select([withoutVolumes])).toThrow("No volumes for A-USDT");
	});

	it("refuses invalid input", () => {
		const rule = TREND_BASKET_UNIVERSE_RULE;
		expect(() => selectUniverse([], MONTH_START + DAY_MS, rule)).toThrow("first day of a month");
		expect(() => select([candidate("A"), candidate("A")])).toThrow("unique");
		expect(() => select([candidate("A", Number.NaN)])).toThrow("Invalid quote volume");
	});
});

const CATEGORIES = [
	"stablecoin",
	"fiat",
	"wrapped",
	"staked",
	"gold",
	"leveraged",
	"tokenized-stock",
] as const;

export type ExclusionCategory = (typeof CATEGORIES)[number];

export interface ExclusionList {
	/** UTC day on which the list was last reviewed, as `YYYY-MM-DD`. */
	reviewedOn: string;
	/** Category by base asset. */
	assets: ReadonlyMap<string, ExclusionCategory>;
}

/** `reviewedOn` is a UTC day, as `YYYY-MM-DD`. */
export function createExclusionList(
	reviewedOn: string,
	assets: Partial<Record<ExclusionCategory, ReadonlyArray<string>>>,
): ExclusionList {
	return {
		reviewedOn,
		assets: new Map(
			CATEGORIES.flatMap((category) =>
				(assets[category] ?? []).map((asset) => [asset, category] as const),
			),
		),
	};
}

/**
 * Base assets that a universe must not hold. An asset is excluded only when it is listed here,
 * never because of how its name looks.
 */
export const UNIVERSE_EXCLUSIONS: ExclusionList = createExclusionList("2026-12-31", {
	stablecoin: [
		"AEUR",
		"BFUSD",
		"BUSD",
		"DAI",
		"EURI",
		"FDUSD",
		"PAX",
		"RLUSD",
		"SUSD",
		"TUSD",
		"U",
		"USD1",
		"USDC",
		"USDE",
		"USDP",
		"USDS",
		"USDSB",
		"UST",
		"USTC",
		"XUSD",
	],
	fiat: ["AUD", "EUR", "GBP"],
	wrapped: ["BETH", "BNSOL", "WBETH", "WBTC", "WNXM"],
	gold: ["PAXG", "XAUT"],
	leveraged: [
		"1INCHDOWN",
		"1INCHUP",
		"AAVEDOWN",
		"AAVEUP",
		"ADADOWN",
		"ADAUP",
		"BCHDOWN",
		"BCHUP",
		"BEAR",
		"BNBBEAR",
		"BNBBULL",
		"BNBDOWN",
		"BNBUP",
		"BTCDOWN",
		"BTCUP",
		"BULL",
		"DOTDOWN",
		"DOTUP",
		"EOSBEAR",
		"EOSBULL",
		"EOSDOWN",
		"EOSUP",
		"ETHBEAR",
		"ETHBULL",
		"ETHDOWN",
		"ETHUP",
		"FILDOWN",
		"FILUP",
		"LINKDOWN",
		"LINKUP",
		"LTCDOWN",
		"LTCUP",
		"SUSHIDOWN",
		"SUSHIUP",
		"SXPDOWN",
		"SXPUP",
		"TRXDOWN",
		"TRXUP",
		"UNIDOWN",
		"UNIUP",
		"XLMDOWN",
		"XLMUP",
		"XRPBEAR",
		"XRPBULL",
		"XRPDOWN",
		"XRPUP",
		"XTZDOWN",
		"XTZUP",
		"YFIDOWN",
		"YFIUP",
	],
});

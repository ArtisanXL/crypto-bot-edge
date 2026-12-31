export type ExclusionCategory = "stablecoin" | "fiat" | "wrapped" | "gold" | "leveraged";

export interface ExclusionList {
	/** UTC day on which the list was last reviewed, as `YYYY-MM-DD`. */
	reviewedOn: string;
	/** Category by base asset. */
	assets: ReadonlyMap<string, ExclusionCategory>;
}

const ASSETS: Record<ExclusionCategory, ReadonlyArray<string>> = {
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
};

/**
 * Base assets that a universe must not hold. An asset is excluded only when it is listed here,
 * never because of how its name looks.
 */
export const UNIVERSE_EXCLUSIONS: ExclusionList = {
	reviewedOn: "2026-12-31",
	assets: new Map(
		(["stablecoin", "fiat", "wrapped", "gold", "leveraged"] as const).flatMap((category) =>
			ASSETS[category].map((asset) => [asset, category] as const),
		),
	),
};

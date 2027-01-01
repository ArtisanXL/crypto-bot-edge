import { DAY_MS } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import type { Dataset } from "../src/dataset.ts";
import { listCandidates } from "../src/dataset.ts";

const MONTH_START = Date.UTC(2025, 1, 1);

/** Trades daily from 2024-12-01 until `daysBefore` whole days before the month start. */
function instrument(id: string, daysBefore: number): Dataset["instruments"][number] {
	const listedAt = Date.UTC(2024, 11, 1);
	const count = (MONTH_START - listedAt) / DAY_MS - daysBefore;
	return {
		id,
		listedAt,
		tickSize: "1",
		lotSize: "1",
		candles: Array.from({ length: count }, (_, day) => [listedAt + day * DAY_MS, 1, 1, 1, 1, 1, 7]),
		fillVolumes: [],
	};
}

describe("the candidates of a recorded month", () => {
	it("have the assets of their pair, also when a ticker was used again", () => {
		const { candidates } = listCandidates(
			[instrument("LUNA-USDT:2024-12-01", 0), instrument("BTC-USDT", 0)],
			MONTH_START,
		);
		expect(candidates.map(({ baseAsset, quoteAsset }) => [baseAsset, quoteAsset])).toEqual([
			["LUNA", "USDT"],
			["BTC", "USDT"],
		]);
	});

	it("leave out an instrument once its eighth candle in a row is missing", () => {
		const { candidates, unavailable } = listCandidates(
			[instrument("SEVEN-USDT", 7), instrument("EIGHT-USDT", 8)],
			MONTH_START,
		);
		expect(candidates.map(({ instrumentId }) => instrumentId)).toEqual(["SEVEN-USDT"]);
		expect(unavailable).toEqual(["EIGHT-USDT"]);
	});

	it("hold nothing from the month start on", () => {
		const traded = instrument("BTC-USDT", -5);
		const { candidates, unavailable } = listCandidates(
			[traded, { ...traded, id: "NEW-USDT", listedAt: MONTH_START }],
			MONTH_START,
		);
		expect(unavailable).toEqual([]);
		expect(candidates.map(({ instrumentId }) => instrumentId)).toEqual(["BTC-USDT"]);
		expect(candidates[0]?.dailyQuoteVolumes?.at(-1)?.openTime).toBe(MONTH_START - DAY_MS);
	});
});

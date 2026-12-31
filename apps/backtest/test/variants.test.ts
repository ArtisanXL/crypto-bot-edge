import { readFileSync } from "node:fs";
import { DAY_MS } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import { simulate } from "../src/backtest.ts";
import type { Dataset } from "../src/dataset.ts";
import { datasetSchema } from "../src/dataset.ts";
import { parseRegistration } from "../src/registration.ts";
import { createTrendBasketConfig } from "../src/report.ts";
import { createFixedUniverseVariant } from "../src/variants.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const trends = datasetSchema.parse(JSON.parse(read("../fixtures/made-up-trends.json")));
const registration = parseRegistration(read("../registrations/trend-basket.json"));
const from = Date.UTC(2024, 6, 1);

/** Copies of one coin, each with its own constant daily quote volume in millions of USDT. */
function coinsWithVolumes(volumes: Record<string, number>): Dataset {
	const [coin] = trends.instruments;
	if (!coin) {
		throw new Error("Missing instrument");
	}
	return datasetSchema.parse({
		...trends,
		instruments: Object.entries(volumes).map(([id, millions]) => ({
			...coin,
			id,
			candles: coin.candles.map((candle) => candle.with(6, millions * 1e6)),
		})),
	});
}

function selectFrom(dataset: Dataset, time = from) {
	return createFixedUniverseVariant(dataset, registration, time).fixedUniverse;
}

describe("the fixed universe", () => {
	it("holds the 12 largest coins that the monthly rule accepts", () => {
		const names = Array.from({ length: 14 }, (_, index) => `C${index}-USDT`);
		const volumes = Object.fromEntries(names.map((id, index) => [id, 10 + index]));
		const dataset = coinsWithVolumes({ ...volumes, "PAXG-USDT": 99, "C99-BTC": 99, "LOW-USDT": 1 });
		expect(selectFrom(dataset)).toEqual(names.toReversed().slice(0, 12));
	});

	it("is chosen at the start of the first month, without anything later", () => {
		const surge = from + 5 * DAY_MS;
		const dataset = coinsWithVolumes({ "A-USDT": 10, "B-USDT": 5, "LATE-USDT": 1 });
		const changed = datasetSchema.parse({
			...dataset,
			instruments: dataset.instruments.map((item) => ({
				...item,
				candles: item.candles.map((candle) =>
					item.id === "LATE-USDT" && candle[0] >= from ? candle.with(6, 1e12) : candle,
				),
			})),
		});
		expect(selectFrom(changed)).toEqual(["A-USDT", "B-USDT"]);
		expect(selectFrom(changed, surge)).toEqual(["A-USDT", "B-USDT"]);
	});

	it("is empty while no coin is old enough, and then holds only cash", async () => {
		const early = Date.UTC(2023, 8, 1);
		const { strategy, orderMinimum, fixedUniverse } = createFixedUniverseVariant(
			trends,
			registration,
			early,
		);
		expect(fixedUniverse).toEqual([]);
		const { result } = await simulate(
			{
				config: createTrendBasketConfig(registration, 0.002),
				dataset: trends,
				orderMinimum,
				from: early,
				to: early + 3 * DAY_MS,
			},
			strategy,
		);
		expect(result).toMatchObject({ tradeCount: 0, finalEquity: "1000.00" });
	});

	it("keeps trading the other coins after one is settled, and takes in no new one", async () => {
		const { strategy, orderMinimum, fixedUniverse } = createFixedUniverseVariant(
			trends,
			registration,
			from,
		);
		const { cycles, orders, settlements } = await simulate(
			{
				config: createTrendBasketConfig(registration, 0.002),
				dataset: trends,
				orderMinimum,
				from,
				to: Date.UTC(2025, 6, 1),
			},
			strategy,
		);
		expect(settlements.map(({ instrumentId }) => instrumentId)).toEqual(["GONE-USDT"]);
		const settledAt = Date.UTC(2025, 1, 18);
		const later = orders.filter(({ createdAt }) => createdAt >= settledAt);
		expect(later.some(({ side, status }) => side === "buy" && status === "filled")).toBe(true);
		expect(later.map(({ instrumentId }) => instrumentId)).not.toContain("GONE-USDT");
		const held = new Set(cycles.flatMap(({ targets }) => Object.keys(targets)));
		expect([...held].every((id) => fixedUniverse?.includes(id))).toBe(true);
	});
});

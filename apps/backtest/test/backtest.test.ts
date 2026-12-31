import { readFileSync } from "node:fs";
import type { Strategy } from "@crypto-bot-edge/core";
import { DAY_MS, parseTradingAccountConfig } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import { runBacktest, runBuyAndHold, simulate } from "../src/backtest.ts";
import type { Dataset } from "../src/dataset.ts";
import { datasetSchema } from "../src/dataset.ts";

const file = new URL("../fixtures/made-up-prices.json", import.meta.url);
const fixture = datasetSchema.parse(JSON.parse(readFileSync(file, "utf8")));
const from = Date.UTC(2025, 0, 2);
const to = Date.UTC(2025, 1, 10);

function options(feeRate = "0.001", dataset: Dataset = fixture) {
	return {
		config: parseTradingAccountConfig({
			id: "test",
			mode: "paper",
			strategy: {
				kind: "fixed-weight",
				interval: "1d",
				weights: { "BTC-USDT": 0.15, "ETH-USDT": 0.15 },
			},
			risk: {},
			execution: {},
			paper: { initialCash: "10000", feeRate, slippageRate: "0.001" },
		}),
		dataset,
		orderMinimum: "5",
		from,
		to,
	};
}

/** Holds each instrument only after a day on which its price rose. */
const followsYesterday: Strategy = {
	id: "follows-yesterday",
	version: "1",
	interval: "1d",
	universe: ["BTC-USDT", "ETH-USDT", "SOL-USDT"],
	lookback: 1,
	decide: ({ universe, candles }) => ({
		targets: new Map(
			universe.map((id) => {
				const candle = candles.get(id)?.[0];
				return [id, candle && candle.close > candle.open ? 0.15 : 0];
			}),
		),
		state: null,
	}),
};

/** Keeps everything known at 00:35 UTC on `day` and triples all later prices. */
function withOtherFuture(dataset: Dataset, day: number): Dataset {
	return {
		...dataset,
		instruments: dataset.instruments.map((item) => ({
			...item,
			candles: item.candles.map(([time, open, high, low, close, base, quote]) =>
				time < day
					? [time, open, high, low, close, base, quote]
					: [time, open * 3, high * 3, low, low, base, quote],
			),
			fillVolumes: item.fillVolumes.map(([time, base, quote]) =>
				time < day + DAY_MS ? [time, base, quote] : [time, base, String(Number(quote) * 3)],
			),
		})),
	};
}

function withCandles(
	update: (candles: Dataset["instruments"][number]["candles"]) => object,
): object {
	return {
		...fixture,
		instruments: fixture.instruments.map((item) => ({ ...item, candles: update(item.candles) })),
	};
}

describe("a backtest on recorded candles", () => {
	it("gives the same result for the same inputs", async () => {
		const first = await runBacktest(options());
		expect(await runBacktest(options())).toEqual(first);
		expect(first.tradeCount).toBeGreaterThan(2);
		expect(first.averageExposure).toBeCloseTo(0.3, 1);
	});

	it("returns less when fees are higher", async () => {
		const cheap = await runBacktest(options("0"));
		const expensive = await runBacktest(options("0.01"));
		expect(expensive.netReturn).toBeLessThan(cheap.netReturn);
	});

	it("buys the benchmark once", async () => {
		const benchmark = await runBuyAndHold(options());
		expect(benchmark.tradeCount).toBe(2);
		expect(benchmark.averageExposure).toBeGreaterThan(0.95);
	});

	it("decides once per day, at 00:35 UTC only", async () => {
		const { cycles, orders } = await simulate(options(), followsYesterday);
		expect(cycles).toHaveLength(39);
		const times = [...cycles, ...orders].map((item) => item.createdAt % DAY_MS);
		expect(new Set(times)).toEqual(new Set([35 * 60_000]));
	});

	it("does not let later prices change earlier orders", async () => {
		const day = Date.UTC(2025, 0, 20);
		const upToDay = async (dataset: Dataset) => {
			const { orders } = await simulate(options("0.001", dataset), followsYesterday);
			return orders.filter((order) => order.createdAt < day + DAY_MS);
		};
		const orders = await upToDay(fixture);
		expect(orders.length).toBeGreaterThan(10);
		expect(orders.some((order) => order.createdAt > day)).toBe(true);
		expect(await upToDay(withOtherFuture(fixture, day))).toEqual(orders);
	});

	it("keeps an instrument at its last price on days without a candle", async () => {
		const lost = new Set([Date.UTC(2025, 0, 10), Date.UTC(2025, 0, 11)]);
		const gapped = {
			...fixture,
			instruments: fixture.instruments.map((item) =>
				item.id === "BTC-USDT"
					? { ...item, candles: item.candles.filter(([time]) => !lost.has(time)) }
					: item,
			),
		};
		const { cycles, result } = await simulate(options("0.001", gapped));
		expect(cycles).toHaveLength(39);
		expect(cycles.filter(({ targets }) => !("BTC-USDT" in targets))).toHaveLength(2);
		const complete = await runBacktest(options());
		expect(result.maxDrawdown).toBeCloseTo(complete.maxDrawdown, 2);

		const benchmark = await runBuyAndHold(options("0.001", gapped));
		expect(benchmark.tradeCount).toBe(2);
	});

	it("refuses data that is not a fixture", async () => {
		const real: Dataset = { ...fixture, kind: "archive" };
		await expect(runBacktest(options("0.001", real))).rejects.toThrow("Only fixture datasets");
		await expect(runBuyAndHold(options("0.001", real))).rejects.toThrow("Only fixture datasets");
	});

	it("refuses a dataset with candles out of order or not at midnight", () => {
		expect(() => datasetSchema.parse(withCandles((candles) => candles.toReversed()))).toThrow(
			"order",
		);
		const shifted = withCandles((candles) => candles.map(([time, ...rest]) => [time + 1, ...rest]));
		expect(() => datasetSchema.parse(shifted)).toThrow("00:00 UTC");
	});
});

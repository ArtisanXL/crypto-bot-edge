import { readFileSync } from "node:fs";
import { DAY_MS } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import { simulate } from "../src/backtest.ts";
import type { Baseline } from "../src/baselines.ts";
import { createBaselines } from "../src/baselines.ts";
import type { Dataset } from "../src/dataset.ts";
import { datasetSchema } from "../src/dataset.ts";
import { parseRegistration } from "../src/registration.ts";
import { createTrendBasketConfig } from "../src/report.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const trends = datasetSchema.parse(JSON.parse(read("../fixtures/made-up-trends.json")));
const registration = parseRegistration(read("../registrations/trend-basket.json"));
const config = createTrendBasketConfig(registration, 0.002);
const from = Date.UTC(2024, 6, 1);
const crashDay = Date.UTC(2024, 7, 15);

/** From 00:05 UTC on the crash day, every price is its recorded one times this factor. */
const CRASH: Record<string, number> = { "BTC-USDT": 0.7, "ETH-USDT": 0.3, "SOL-USDT": 0.5 };

const crashed: Dataset = datasetSchema.parse({
	...trends,
	instruments: trends.instruments.map((item) => {
		const factor = CRASH[item.id] ?? 0.6;
		return {
			...item,
			candles: item.candles.map(([time, open, high, low, close, base, quote]) =>
				time < crashDay
					? [time, open, high, low, close, base, quote]
					: [time, open * factor, high * factor, low * factor, close * factor, base, quote],
			),
			fillVolumes: item.fillVolumes.map(([time, base, quote]) =>
				time < crashDay ? [time, base, quote] : [time, base, (Number(quote) * factor).toFixed(8)],
			),
		};
	}),
});

function find(name: Baseline["baseline"], dataset = trends): Baseline {
	const baseline = createBaselines(dataset, config, from).find((item) => item.baseline === name);
	if (!baseline) {
		throw new Error(`Missing baseline ${name}`);
	}
	return baseline;
}

function run(baseline: Pick<Baseline, "config" | "strategy">, dataset = trends, days = 365) {
	const to = from + days * DAY_MS;
	return simulate(
		{ config: baseline.config, dataset, orderMinimum: "5", from, to },
		baseline.strategy,
	);
}

describe("holding Bitcoin", () => {
	it.each([
		["a normal year", trends],
		["a year with a crash", crashed],
	])("makes one buy and no later trade in %s", async (_, dataset) => {
		const { result, orders } = await run(find("hold-bitcoin"), dataset);
		expect(orders).toMatchObject([
			{ instrumentId: "BTC-USDT", side: "buy", status: "filled", createdAt: from + 35 * 60_000 },
		]);
		expect(result.averageExposure).toBeGreaterThan(0.95);
	});

	it("waits for the first candle, and keeps the position while later ones are missing", async () => {
		const missing = new Set([from - DAY_MS, from + 9 * DAY_MS, from + 10 * DAY_MS]);
		const gapped = datasetSchema.parse({
			...trends,
			instruments: trends.instruments.map((item) => ({
				...item,
				candles: item.candles.filter(([time]) => item.id !== "BTC-USDT" || !missing.has(time)),
			})),
		});
		const { orders } = await run(find("hold-bitcoin", gapped), gapped, 30);
		expect(orders).toMatchObject([{ status: "filled", createdAt: from + DAY_MS + 35 * 60_000 }]);
	});

	it("needs Bitcoin in the dataset", () => {
		const instruments = trends.instruments.filter(({ id }) => id !== "BTC-USDT");
		expect(() => createBaselines({ ...trends, instruments }, config, from)).toThrow("BTC-USDT");
	});
});

describe("holding the equal-weight basket", () => {
	it.each([
		["a normal year", trends],
		["a crash between the decision price and the fill", crashed],
	])("buys the first universe once in equal parts, whatever follows: %s", async (_, dataset) => {
		const baseline = find("hold-basket", dataset);
		const { orders, settlements } = await run(baseline, dataset);
		expect(orders.map(({ instrumentId }) => instrumentId)).toEqual(
			baseline.fixedUniverse?.toSorted(),
		);
		expect(orders).toHaveLength(5);
		for (const { side, status, createdAt, averagePrice, filledQuantity } of orders) {
			expect([side, status, createdAt]).toEqual(["buy", "filled", from + 35 * 60_000]);
			expect(Number(averagePrice) * Number(filledQuantity)).toBeCloseTo(198, -1);
		}
		expect(settlements.map(({ instrumentId }) => instrumentId)).toEqual(["GONE-USDT"]);
	});
});

describe("the loss limits", () => {
	it("stop no baseline in a crash that reaches them", async () => {
		for (const baseline of createBaselines(crashed, config, from)) {
			const { result } = await run(baseline, crashed, 90);
			expect(result.blockedOrders).toBe(0);
			expect(result.tradeCount).toBeGreaterThan(0);
		}
		const { result: held } = await run(find("hold-basket", crashed), crashed, 90);
		expect(held.drawdownLimitHitAt).toBe("2024-08-15T23:59:00.000Z");
		const { strategy } = find("volatility-basket", crashed);
		const { orders } = await run({ config, strategy }, crashed, 90);
		expect(orders.map(({ reason }) => reason)).toContain("daily-loss-limit");
	});
});

describe("the baselines that trade", () => {
	it.each(["volatility-basket", "single-model"] as const)(
		"differ from the primary only in the daily loss limit: %s",
		(name) => {
			const baseline = find(name);
			expect(baseline.fixedUniverse).toBeNull();
			expect({
				...baseline.config,
				risk: { ...baseline.config.risk, maxDailyLoss: config.risk.maxDailyLoss },
			}).toEqual(config);
			expect(baseline.config.risk.maxDailyLoss.toString()).toBe("1");
		},
	);

	it("use one 20-day model in the single model", () => {
		expect(find("single-model").strategy).toMatchObject({
			id: "trend-basket",
			parameters: { lookbacks: [20] },
		});
	});
});

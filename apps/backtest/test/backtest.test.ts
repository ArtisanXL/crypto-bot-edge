import { readFileSync } from "node:fs";
import type { Strategy } from "@crypto-bot-edge/core";
import { DAY_MS, Decimal, parseTradingAccountConfig } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import { runBacktest, runBuyAndHold, simulate } from "../src/backtest.ts";
import type { Dataset } from "../src/dataset.ts";
import { datasetSchema } from "../src/dataset.ts";
import { parseRegistration } from "../src/registration.ts";
import { createTrendBasketConfig } from "../src/report.ts";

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
	universe: { kind: "fixed", instrumentIds: ["BTC-USDT", "ETH-USDT", "SOL-USDT"] },
	parameters: null,
	history: { withState: 1, withoutState: 1 },
	decide: ({ universe, candles }) => ({
		targets: new Map(
			universe.map((id) => {
				const candle = candles.get(id)?.at(-1);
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

/**
 * Two coins at a constant price of 2 that trade from 2025-01-01 for 30 days. GONE-USDT has no
 * candle on the days in `missing`, counted from 0, and no trades in the fill window of `quiet` days.
 */
function haltedOptions(days: number, missing: ReadonlyArray<number>, quiet = missing) {
	const start = Date.UTC(2025, 0, 1);
	const instrument = (id: string, without: ReadonlyArray<number>, still: ReadonlyArray<number>) => {
		const allDays = Array.from({ length: 30 }, (_, day) => day);
		return {
			id,
			listedAt: start,
			tickSize: "0.0001",
			lotSize: "1",
			candles: allDays
				.filter((day) => !without.includes(day))
				.map((day) => [start + day * DAY_MS, 2, 2, 2, 2, 1000, 2000]),
			fillVolumes: allDays
				.filter((day) => !still.includes(day))
				.map((day) => [start + day * DAY_MS + 5 * 60_000, "10", "20"]),
		};
	};
	return {
		config: parseTradingAccountConfig({
			id: "test",
			mode: "paper",
			strategy: {
				kind: "fixed-weight",
				interval: "1d",
				weights: { "GONE-USDT": 0.2, "KEPT-USDT": 0.2 },
			},
			risk: { maxPositionWeight: "0.5", maxDailyLoss: "1" },
			execution: { cashBuffer: "0", minTradeWeight: "0.05" },
			paper: { initialCash: "100", feeRate: "0.001", slippageRate: "0" },
		}),
		dataset: datasetSchema.parse({
			kind: "fixture",
			source: "test",
			instruments: [instrument("GONE-USDT", missing, quiet), instrument("KEPT-USDT", [], [])],
		}),
		orderMinimum: "19",
		from: start + DAY_MS,
		to: start + days * DAY_MS,
	};
}

const daysFrom = (first: number, count: number) =>
	Array.from({ length: count }, (_, index) => first + index);

function withCandles(
	update: (candles: Dataset["instruments"][number]["candles"]) => object,
): object {
	return {
		...fixture,
		instruments: fixture.instruments.map((item) => ({ ...item, candles: update(item.candles) })),
	};
}

/** Everything that a buyer of GONE-USDT is shown and orders. */
async function recordInputs(missing: ReadonlyArray<number>) {
	const inputs: Array<unknown> = [];
	const { orders } = await simulate(haltedOptions(20, missing), {
		...followsYesterday,
		universe: { kind: "fixed", instrumentIds: ["GONE-USDT", "KEPT-USDT"] },
		decide: (input) => {
			inputs.push(structuredClone(input));
			return { targets: new Map([["GONE-USDT", 0.2]]), state: null };
		},
	});
	return { inputs, orders };
}

describe("a coin that stops trading", () => {
	const gone = daysFrom(5, 25);

	it("is unchanged after seven missing candles and settled at a loss at the eighth", async () => {
		const halted = await simulate(haltedOptions(13, gone));
		expect(halted.settlements).toEqual([]);
		expect(halted.result).toMatchObject({ finalEquity: "99.96", fees: "0.04" });

		const { settlements, orders, result } = await simulate(haltedOptions(14, gone));
		expect(settlements).toHaveLength(1);
		expect(settlements[0]).toMatchObject({ instrumentId: "GONE-USDT", status: "filled" });
		expect(settlements[0]?.filledQuantity.toString()).toBe("10");
		expect(settlements[0]?.averagePrice?.toString()).toBe("1.8");
		expect(settlements[0]?.fee.toString()).toBe("0.018");
		expect(orders).toHaveLength(2);
		expect(result).toMatchObject({ finalEquity: "97.94", fees: "0.06" });
	});

	it("counts halted days until the settlement", async () => {
		expect((await runBacktest(haltedOptions(5, gone))).haltedDays).toBe(0);
		expect((await runBacktest(haltedOptions(13, gone))).haltedDays).toBe(8);
		expect((await runBacktest(haltedOptions(20, gone))).haltedDays).toBe(8);
		expect((await runBacktest(haltedOptions(20, [], [5]))).haltedDays).toBe(1);
	});

	it("refuses to sell while it is halted, and trades again after seven missing candles", async () => {
		const sellFrom = Date.UTC(2025, 0, 6);
		const buyAgainFrom = Date.UTC(2025, 0, 17);
		const exits: Strategy = {
			id: "exits",
			version: "1",
			interval: "1d",
			universe: { kind: "fixed", instrumentIds: ["GONE-USDT", "KEPT-USDT"] },
			parameters: null,
			history: { withState: 1, withoutState: 1 },
			decide: ({ candleOpenTime }) => {
				const day = candleOpenTime + DAY_MS;
				const isHeld = day < sellFrom || day >= buyAgainFrom;
				return { targets: new Map(isHeld ? [["GONE-USDT", 0.21]] : []), state: null };
			},
		};
		const missing = daysFrom(6, 7);
		const { orders, settlements } = await simulate(
			haltedOptions(20, missing, daysFrom(5, 8)),
			exits,
		);
		expect(settlements).toEqual([]);
		expect(
			orders.map(({ side, status, reason, createdAt }) => [
				side,
				status,
				reason,
				new Date(createdAt).toISOString().slice(0, 10),
			]),
		).toEqual([
			["buy", "filled", null, "2025-01-02"],
			["sell", "rejected", "no-market-data", "2025-01-06"],
			["sell", "rejected", "no-market-data", "2025-01-07"],
			["sell", "filled", null, "2025-01-15"],
			["buy", "filled", null, "2025-01-17"],
		]);
	});

	it("gives the strategy the same input as a coin that trades on, until its last day", async () => {
		const ends = await recordInputs(gone);
		const continues = await recordInputs([]);
		expect(ends.inputs.slice(0, 5)).toEqual(continues.inputs.slice(0, 5));
		expect(ends.inputs[5]).not.toEqual(continues.inputs[5]);
		expect(ends.orders).toEqual(continues.orders);
	});
});

/** GONE-USDT and KEPT-USDT trade from the start, and NEXT-USDT from 2025-01-20 on. */
function monthlyOptions(missing: ReadonlyArray<number>) {
	const base = haltedOptions(29, missing);
	const [, kept] = base.dataset.instruments;
	if (!kept) {
		throw new Error("Missing instrument");
	}
	const shift = 17 * DAY_MS;
	const instruments = base.dataset.instruments.map((item) => ({
		...item,
		listedAt: item.listedAt + shift,
		candles: item.candles.map(([time, ...rest]) => [time + shift, ...rest]),
		fillVolumes: item.fillVolumes.map(([time, ...rest]) => [time + shift, ...rest]),
	}));
	const listedAt = Date.UTC(2025, 0, 20);
	const next = {
		...kept,
		id: "NEXT-USDT",
		listedAt,
		candles: kept.candles
			.map(([time, ...rest]) => [time + shift, ...rest.with(-1, 9000)])
			.filter(([time = 0]) => time >= listedAt),
		fillVolumes: kept.fillVolumes
			.map(([time, ...rest]) => [time + shift, ...rest] as const)
			.filter(([time]) => time >= listedAt),
	};
	return {
		...base,
		dataset: datasetSchema.parse({ ...base.dataset, instruments: [...instruments, next] }),
		from: Date.UTC(2025, 1, 1),
		to: Date.UTC(2025, 1, 15),
	};
}

/** Selects the two instruments with the highest volume, whatever their age. */
const volumeRanked: Strategy = {
	...followsYesterday,
	universe: {
		kind: "monthly",
		rule: {
			size: 2,
			quoteAsset: "USDT",
			minListedDays: 0,
			volumeDays: 3,
			medianVolumeAbove: 1,
			exclusions: { reviewedOn: "2025-01-01", assets: new Map() },
		},
	},
	decide: ({ universe }) => ({ targets: new Map(universe.map((id) => [id, 0.2])), state: null }),
};

describe("a monthly universe in a backtest", () => {
	it("holds the instruments that had the highest volume before the month", async () => {
		const { cycles } = await simulate(monthlyOptions([]), volumeRanked);
		expect(cycles).toHaveLength(14);
		expect(Object.keys(cycles[0]?.targets ?? {})).toEqual(["NEXT-USDT", "GONE-USDT"]);
	});

	it("leaves the slot of a settled instrument empty and keeps trading the other", async () => {
		const options = monthlyOptions(daysFrom(16, 14));
		const { cycles, settlements } = await simulate(options, volumeRanked);
		expect(settlements.map(({ instrumentId }) => instrumentId)).toEqual(["GONE-USDT"]);
		expect(cycles).toHaveLength(14);
		expect(Object.keys(cycles.at(-1)?.targets ?? {})).toEqual(["NEXT-USDT"]);
	});
});

describe("a fixed universe in a backtest", () => {
	it("is still decided after most of its instruments are delisted, held or not", async () => {
		const base = haltedOptions(25, daysFrom(5, 25));
		const [gone, kept] = base.dataset.instruments;
		const ids = ["GONE-USDT", "FLAT-USDT", "LATE-USDT"];
		const listedAt = Date.UTC(2025, 0, 16);
		const late = {
			...kept,
			id: "LATE-USDT",
			listedAt,
			candles: kept?.candles.filter(([time]) => time >= listedAt),
			fillVolumes: kept?.fillVolumes.filter(([time]) => time >= listedAt),
		};
		const dataset = datasetSchema.parse({
			...base.dataset,
			instruments: [gone, kept, { ...gone, id: "FLAT-USDT" }, late],
		});
		const { cycles, settlements } = await simulate(
			{ ...base, dataset },
			{
				...followsYesterday,
				universe: { kind: "fixed", instrumentIds: ids },
				decide: () => ({
					targets: new Map([
						["GONE-USDT", 0.2],
						["LATE-USDT", 0.2],
					]),
					state: null,
				}),
			},
		);
		expect(settlements).toHaveLength(1);
		expect(cycles.at(-1)?.createdAt).toBe(base.to - DAY_MS + 35 * 60_000);
		expect(cycles.at(-1)?.targets).toEqual({ "LATE-USDT": 0.2 });
	});
});

describe("the drawdown limit in a backtest", () => {
	const crashDay = Date.UTC(2025, 0, 6);

	/** Both coins, 40% of equity together, lose half of their price at 00:05 UTC on the crash day. */
	function crashOptions() {
		const base = haltedOptions(12, []);
		return {
			...base,
			orderMinimum: "5",
			dataset: datasetSchema.parse({
				...base.dataset,
				instruments: base.dataset.instruments.map((item) => ({
					...item,
					candles: item.candles.map((candle) =>
						candle[0] < crashDay ? candle : [candle[0], 1, 1, 1, 1, 1000, 1000],
					),
					fillVolumes: item.fillVolumes.map((volume) =>
						volume[0] < crashDay ? volume : [volume[0], "10", "10"],
					),
				})),
			}),
		};
	}

	it("records the first breach at the second reading", async () => {
		expect(await runBacktest(crashOptions())).toMatchObject({
			drawdownLimitHitAt: "2025-01-06T23:59:00.000Z",
			blockedOrders: 0,
			rejectedOrders: 0,
		});
		expect((await runBacktest(haltedOptions(12, []))).drawdownLimitHitAt).toBeNull();
	});

	it("does not stop orders after the breach", async () => {
		const buysLate: Strategy = {
			...followsYesterday,
			universe: { kind: "fixed", instrumentIds: ["GONE-USDT", "KEPT-USDT"] },
			decide: ({ candleOpenTime }) => ({
				targets: new Map([
					["GONE-USDT", 0.45],
					["KEPT-USDT", candleOpenTime > crashDay ? 0.2 : 0],
				]),
				state: null,
			}),
		};
		const { result, orders } = await simulate(crashOptions(), buysLate);
		expect(result.drawdownLimitHitAt).not.toBeNull();
		expect(
			orders
				.filter(({ createdAt }) => createdAt > crashDay + DAY_MS)
				.map(({ side, instrumentId, status }) => `${side} ${instrumentId} ${status}`),
		).toContain("buy KEPT-USDT filled");
	});
});

describe("the daily loss limit in a backtest", () => {
	it("blocks buys on the day of a crash and is counted", async () => {
		const base = haltedOptions(12, []);
		const crashDay = Date.UTC(2025, 0, 6);
		const dataset = datasetSchema.parse({
			...base.dataset,
			instruments: base.dataset.instruments.map((item) => ({
				...item,
				fillVolumes: item.fillVolumes.map((volume) =>
					volume[0] < crashDay ? volume : [volume[0], "10", "10"],
				),
				candles: item.candles.map((candle) =>
					candle[0] < crashDay ? candle : [candle[0], 1, 1, 1, 1, 1000, 1000],
				),
			})),
		});
		const run = async (maxDailyLoss: string) => {
			const limited = parseTradingAccountConfig({
				id: "test",
				mode: "paper",
				strategy: { kind: "fixed-weight", interval: "1d", weights: { "GONE-USDT": 0.4 } },
				risk: { maxPositionWeight: "0.5", maxDailyLoss },
				execution: { cashBuffer: "0" },
				paper: { initialCash: "100", feeRate: "0", slippageRate: "0" },
			});
			const { orders, result } = await simulate({
				...base,
				config: limited,
				dataset,
				orderMinimum: "5",
			});
			return {
				blocked: result.blockedOrders,
				orders: orders.map(({ status, reason, createdAt }) => [
					new Date(createdAt).getUTCDate(),
					status,
					reason,
				]),
			};
		};
		expect(await run("0.03")).toEqual({
			blocked: 1,
			orders: [
				[2, "filled", null],
				[6, "blocked", "daily-loss-limit"],
				[7, "filled", null],
			],
		});
		expect((await run("1")).blocked).toBe(0);
	});
});

describe("a delayed backtest", () => {
	const trends = datasetSchema.parse(
		JSON.parse(readFileSync(new URL("../fixtures/made-up-trends.json", import.meta.url), "utf8")),
	);

	it("trades every target one day later, exits and reselections included", async () => {
		const registration = parseRegistration(
			readFileSync(new URL("../registrations/trend-basket.json", import.meta.url), "utf8"),
		);
		const config = createTrendBasketConfig(registration, registration.costPerSide.deciding);
		const period = {
			config,
			dataset: trends,
			orderMinimum: "5",
			from: Date.UTC(2024, 6, 1),
			to: Date.UTC(2024, 9, 15),
		};
		const prompt = await simulate(period);
		const late = await simulate({ ...period, delayDays: 1 });
		const decisions = ({ cycles }: typeof late, shift: number) =>
			cycles.map(({ targets, createdAt }) => ({ targets, time: createdAt + shift }));
		expect(decisions(late, 0)).toEqual(decisions(prompt, DAY_MS).slice(0, -1));
		const held = prompt.cycles.map(({ targets }) => Object.keys(targets));
		const exits = held.filter((ids, index) => held[index - 1]?.some((id) => !ids.includes(id)));
		expect(exits.length).toBeGreaterThan(0);
	});

	it("reselects and closes one day later", async () => {
		const surge = Date.UTC(2024, 7, 15);
		const dataset = {
			...trends,
			instruments: trends.instruments.map((item) => ({
				...item,
				candles: item.candles.map((candle) =>
					item.id === "THIN-USDT" && candle[0] >= surge ? candle.with(6, 1e12) : candle,
				),
			})),
		};
		const { universe } = volumeRanked;
		if (universe.kind !== "monthly") {
			throw new Error("Expected a monthly universe");
		}
		const holdsFour: Strategy = {
			...volumeRanked,
			universe: { kind: "monthly", rule: { ...universe.rule, size: 4 } },
		};
		const run = async (delayDays: number) => {
			const { cycles, orders } = await simulate(
				{
					...options("0.001", datasetSchema.parse(dataset)),
					from: Date.UTC(2024, 7, 28),
					to: Date.UTC(2024, 8, 6),
					delayDays,
				},
				holdsFour,
			);
			const entry = cycles.find(({ targets }) => "THIN-USDT" in targets);
			const exit = orders.findLast(({ instrumentId }) => instrumentId === "GONE-USDT");
			expect(exit).toMatchObject({ side: "sell", status: "filled" });
			return [entry, exit].map((item) => new Date(item?.createdAt ?? 0).toISOString());
		};
		expect(await run(0)).toEqual(["2024-09-01T00:35:00.000Z", "2024-09-01T00:35:00.000Z"]);
		expect(await run(1)).toEqual(["2024-09-02T00:35:00.000Z", "2024-09-02T00:35:00.000Z"]);
	});

	it("refuses a delay that is not a number of whole days", async () => {
		await expect(simulate({ ...options(), delayDays: 0.5 })).rejects.toThrow("whole days");
		await expect(simulate({ ...options(), delayDays: -1 })).rejects.toThrow("whole days");
	});
});

describe("the details of a result", () => {
	it("splits the profit by coin, settlements included", async () => {
		const { result } = await simulate(haltedOptions(14, daysFrom(5, 25)));
		expect(result.byInstrument).toEqual({
			"GONE-USDT": { netProfit: "-2.04", fees: "0.04", tradeCount: 1 },
			"KEPT-USDT": { netProfit: "-0.02", fees: "0.02", tradeCount: 1 },
		});
		expect(result.tradeCount).toBe(2);
	});

	it("counts fees and slippage as cost drag", async () => {
		const base = haltedOptions(5, []);
		const paper = { ...base.config.paper, slippageRate: new Decimal("0.01") };
		const { result } = await simulate({
			...base,
			orderMinimum: "5",
			config: { ...base.config, paper },
		});
		expect(result.finalEquity).toBe("99.56");
		expect(result.costDrag).toBeCloseTo(((0.4404 / 99.5596) * 365) / 4, 8);
		expect(result.turnover).toBeCloseTo(((40.4 / 99.5596) * 365) / 4, 8);
	});

	it("values the positions at the daily low for the pessimistic drawdown", async () => {
		const base = haltedOptions(5, []);
		const lowDay = Date.UTC(2025, 0, 3);
		const dataset = datasetSchema.parse({
			...base.dataset,
			instruments: base.dataset.instruments.map((item) => ({
				...item,
				candles: item.candles.map((candle) => (candle[0] === lowDay ? candle.with(3, 1) : candle)),
			})),
		});
		const { result } = await simulate({ ...base, dataset });
		expect(result.maxDrawdown).toBeCloseTo(0.0004, 10);
		expect(result.pessimisticDrawdown).toBeCloseTo(0.2004, 10);
	});

	it("counts a change that waits for the order minimum once", async () => {
		const waitingDays = new Set([2, 3, 4, 7, 8]);
		const { result, orders } = await simulate(haltedOptions(12, []), {
			...followsYesterday,
			universe: { kind: "fixed", instrumentIds: ["KEPT-USDT"] },
			decide: ({ candleOpenTime }) => {
				const isLong = waitingDays.has(new Date(candleOpenTime + DAY_MS).getUTCDate());
				return {
					targets: new Map(isLong ? [["KEPT-USDT", 0.1]] : []),
					longModelCounts: new Map([["KEPT-USDT", isLong ? 1 : 0]]),
					state: null,
				};
			},
		});
		expect(orders).toEqual([]);
		expect(result).toMatchObject({ changesDelayedByMinimum: 2, timeInvested: 0 });
	});
});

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

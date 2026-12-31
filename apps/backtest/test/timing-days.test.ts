import { readFileSync } from "node:fs";
import { createTrendBasketStrategy, DAY_MS, TREND_BASKET_LOOKBACKS } from "@crypto-bot-edge/core";
import { FILL_OFFSET_MS } from "@crypto-bot-edge/exchanges";
import { describe, expect, it } from "vite-plus/test";
import { simulate } from "../src/backtest.ts";
import type { Dataset } from "../src/dataset.ts";
import { datasetSchema } from "../src/dataset.ts";
import { createShiftScorer } from "../src/random-timing.ts";
import { parseRegistration } from "../src/registration.ts";
import { createTrendBasketConfig } from "../src/report.ts";
import type { DailyDecision } from "../src/timing-days.ts";
import { assignSlots, createTimingDays, recordDecisions } from "../src/timing-days.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const trends = datasetSchema.parse(JSON.parse(read("../fixtures/made-up-trends.json")));
const registration = parseRegistration(read("../registrations/trend-basket.json"));
const from = Date.UTC(2024, 6, 1);
const days = 365;

async function run(dataset: Dataset = trends, orderMinimum = "5") {
	const { strategy, decisions } = recordDecisions(
		createTrendBasketStrategy(),
		TREND_BASKET_LOOKBACKS.length,
	);
	const simulation = await simulate(
		{
			config: createTrendBasketConfig(registration, 0.002),
			dataset,
			orderMinimum,
			from,
			to: from + days * DAY_MS,
		},
		strategy,
	);
	const timingDays = await createTimingDays(dataset, decisions, simulation.history);
	return { ...simulation, decisions, timingDays };
}

const normal = run();

describe("the slots", () => {
	it("keep a coin while it is selected, and give free slots to entrants in rank order", () => {
		expect(
			assignSlots([
				["C", "A", "B"],
				["B", "C", "A"],
				["E", "B", "D"],
				["D", "E", "B"],
				["B"],
				["A", "B", "E"],
			]),
		).toEqual([
			["C", "A", "B"],
			["C", "A", "B"],
			["E", "D", "B"],
			["E", "D", "B"],
			[null, null, "B"],
			["A", "E", "B"],
		]);
	});
});

describe("the days of a run", () => {
	it("hold exactly the coins that were selected that day, whatever the shift", async () => {
		const { decisions, timingDays } = await normal;
		expect(timingDays).toHaveLength(days);
		const selected = new Map(
			decisions.map(({ day, instruments }) => [day, [...instruments.keys()]]),
		);
		for (const [index, { slots }] of timingDays.entries()) {
			const held = slots.flatMap((slot) => (slot ? [slot.instrumentId] : []));
			expect(held.toSorted()).toEqual(selected.get(from + index * DAY_MS)?.toSorted());
		}
	});

	it("have the long shares and weights behind the engine's targets", async () => {
		const { cycles, timingDays } = await normal;
		let compared = 0;
		for (const { candleOpenTime, targets } of cycles) {
			const day = timingDays[((candleOpenTime ?? 0) + DAY_MS - from) / DAY_MS];
			for (const [id, weight] of Object.entries(targets)) {
				const slot = day?.slots.find((item) => item?.instrumentId === id);
				expect((slot?.longShare ?? 0) * (slot?.fullWeight ?? 0)).toBeCloseTo(weight, 12);
				compared += 1;
			}
		}
		expect(compared).toBeGreaterThan(days);
	});

	it("have the price change from one fill to the next, and the last one to the last close", async () => {
		const { timingDays } = await normal;
		const bitcoin = trends.instruments.find(({ id }) => id === "BTC-USDT");
		const fillPrice = (day: number) => {
			const volumes = (bitcoin?.fillVolumes ?? []).filter(
				([time]) => time >= day + 5 * 60_000 && time < day + FILL_OFFSET_MS,
			);
			const total = (column: 1 | 2) => volumes.reduce((sum, row) => sum + Number(row[column]), 0);
			return total(2) / total(1);
		};
		const returnOn = (index: number) =>
			timingDays[index]?.slots.find((slot) => slot?.instrumentId === "BTC-USDT")?.priceReturn;
		expect(returnOn(10)).toBeCloseTo(
			fillPrice(from + 11 * DAY_MS) / fillPrice(from + 10 * DAY_MS) - 1,
			10,
		);
		const lastDay = from + (days - 1) * DAY_MS;
		const close = bitcoin?.candles.find(([time]) => time === lastDay)?.[4] ?? Number.NaN;
		expect(returnOn(days - 1)).toBeCloseTo(close / fillPrice(lastDay) - 1, 10);
	});

	it("lose a tenth of the last price when a coin is settled, whose slot is then empty", async () => {
		const { timingDays } = await normal;
		const settledOn = (Date.UTC(2025, 1, 18) - from) / DAY_MS;
		const find = (index: number) =>
			timingDays[index]?.slots.find((slot) => slot?.instrumentId === "GONE-USDT");
		expect(find(settledOn - 1)?.priceReturn).toBeCloseTo(-0.1, 12);
		expect(find(settledOn - 2)?.priceReturn).toBe(0);
		expect(find(settledOn)).toBeUndefined();
	});

	it("mark a coin as halted on the days on which the engine could not trade it", async () => {
		const { result, timingDays } = await normal;
		const halted = timingDays.flatMap(({ slots }) => slots.filter((slot) => slot?.isHalted));
		expect(halted).toHaveLength(result.haltedDays);
	});

	it("keep the last close of a coin that crashes on its last day before it is settled", async () => {
		const crashed = datasetSchema.parse({
			...trends,
			instruments: trends.instruments.map((item) => ({
				...item,
				candles: item.candles.map((candle, index) =>
					item.id === "GONE-USDT" && index === item.candles.length - 1
						? candle.with(4, candle[4] / 100).with(3, candle[4] / 100)
						: candle,
				),
			})),
		});
		const { timingDays } = await run(crashed);
		const growth = timingDays.reduce((total, { slots }, index) => {
			const slot = slots.find((item) => item?.instrumentId === "GONE-USDT");
			return slot && index > 200 ? total * (1 + slot.priceReturn) : total;
		}, 1);
		expect(growth).toBeLessThan(0.02);
	});

	it("carry all costs of the engine, each on its own day", async () => {
		const { history, timingDays } = await normal;
		const total = history.fills.reduce(
			(sum, { fee, slippage }) => sum + fee.plus(slippage).toNumber(),
			0,
		);
		const charged = timingDays.reduce((sum, { cost }, index) => {
			const equity = history.days[index]?.decisionEquity ?? 0;
			return sum + (cost / (1 - cost)) * equity;
		}, 0);
		expect(charged).toBeCloseTo(total, 8);
		const [firstFill] = history.fills;
		const firstDay = ((firstFill?.time ?? 0) - FILL_OFFSET_MS - from) / DAY_MS;
		expect(timingDays.findIndex(({ cost }) => cost > 0)).toBe(firstDay);
	});

	it("give a score close to the engine's when no order minimum delays its trades", async () => {
		const { result, timingDays } = await run(trends, "0");
		expect(Math.abs((createShiftScorer(timingDays)(0) ?? 0) - (result.sharpe ?? 0))).toBeLessThan(
			0.1,
		);
	});
});

describe("a day without a decision", () => {
	it("keeps the coins, shares and weights of the day before", async () => {
		const { decisions, history, timingDays } = await normal;
		const skipped = decisions.filter((_, index) => index !== 20);
		const [before, day] = (await createTimingDays(trends, skipped, history)).slice(19, 21);
		const describeSlots = ({ slots }: Pick<(typeof timingDays)[number], "slots">) =>
			slots.map((slot) => slot && [slot.instrumentId, slot.longShare, slot.fullWeight]);
		expect(day && describeSlots(day)).toEqual(before && describeSlots(before));
	});

	it("holds nothing before the first decision", async () => {
		const { history } = await normal;
		const none: Array<DailyDecision> = [];
		const [first] = await createTimingDays(trends, none, history);
		expect(first?.slots).toEqual([]);
	});
});

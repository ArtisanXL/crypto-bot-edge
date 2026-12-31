import type { Strategy } from "@crypto-bot-edge/core";
import { createVolatilityBasketStrategy, DAY_MS, midPrice } from "@crypto-bot-edge/core";
import {
	FILL_OFFSET_MS,
	RecordedMarketData,
	SETTLEMENT_PRICE_RATE,
	VALUATION_OFFSET_MS,
} from "@crypto-bot-edge/exchanges";
import type { Dataset } from "./dataset.ts";
import { toRecordedInstruments } from "./dataset.ts";
import type { AccountHistory } from "./metrics.ts";
import type { SlotDay, TimingDay } from "./random-timing.ts";

type InstrumentDecision = Pick<SlotDay, "longShare" | "fullWeight">;

export interface DailyDecision {
	/** Day on which the decision is traded, UTC epoch ms at 00:00 UTC. */
	day: number;
	/** The whole universe by id, from the highest to the lowest volume when it was selected. */
	instruments: ReadonlyMap<string, InstrumentDecision>;
}

/**
 * Wraps a trend basket with `modelCount` trend models per coin so that a run without a delay adds
 * each of its decisions to `decisions`. The decisions themselves do not change. The full weight is
 * that of the volatility-sized basket, and 0 for a coin without its newest candle.
 */
export function recordDecisions(
	strategy: Strategy,
	modelCount: number,
): { strategy: Strategy; decisions: ReadonlyArray<DailyDecision> } {
	const fullyLong = createVolatilityBasketStrategy();
	const decisions: Array<DailyDecision> = [];
	return {
		decisions,
		strategy: {
			...strategy,
			decide: (input) => {
				const decision = strategy.decide(input);
				const { targets: fullWeights } = fullyLong.decide({ ...input, state: null });
				const describeInstrument = (id: string): InstrumentDecision => ({
					longShare: (decision.longModelCounts?.get(id) ?? 0) / modelCount,
					fullWeight: fullWeights.get(id) ?? 0,
				});
				decisions.push({
					day: input.candleOpenTime + DAY_MS,
					instruments: new Map(input.universe.map((id) => [id, describeInstrument(id)])),
				});
				return decision;
			},
		},
	};
}

/**
 * Gives every selected coin a slot for as long as it stays selected. Entrants take the lowest free
 * slots in the order of their universe. Each universe is that of one day, and null is an empty slot.
 */
export function assignSlots(
	universes: ReadonlyArray<ReadonlyArray<string>>,
): Array<Array<string | null>> {
	let previous: ReadonlyArray<string | null> = [];
	return universes.map((universe) => {
		const slots = previous.map((id) => (id !== null && universe.includes(id) ? id : null));
		for (const id of universe.filter((entrant) => !slots.includes(entrant))) {
			const free = slots.indexOf(null);
			slots[free === -1 ? slots.length : free] = id;
		}
		previous = slots;
		return slots;
	});
}

/** Prices are in the quote asset. An instrument that never had one is left out. */
interface MarketDay {
	/** At 00:35 UTC. The last known price of a halted instrument, a close included. */
	fillPrices: ReadonlyMap<string, number>;
	/** At 23:59 UTC. */
	closePrices: ReadonlyMap<string, number>;
	halted: ReadonlySet<string>;
	delisted: ReadonlySet<string>;
}

async function replayMarket(
	dataset: Dataset,
	instrumentIds: ReadonlyArray<string>,
	days: ReadonlyArray<number>,
): Promise<Array<MarketDay>> {
	let now = 0;
	const marketData = new RecordedMarketData(toRecordedInstruments(dataset, "0"), {
		now: () => now,
	});
	const lastPrices = new Map<string, number>();
	const readPrices = async () => {
		for (const quote of await marketData.getQuotes(instrumentIds)) {
			lastPrices.set(quote.instrumentId, midPrice(quote).toNumber());
		}
		return new Map(lastPrices);
	};
	const market: Array<MarketDay> = [];
	for (const day of days) {
		now = day + FILL_OFFSET_MS;
		const halted = new Set(instrumentIds.filter((id) => marketData.isHalted(id)));
		const delisted = new Set(instrumentIds.filter((id) => marketData.isDelisted(id)));
		const fillPrices = await readPrices();
		now = day + VALUATION_OFFSET_MS;
		market.push({ fillPrices, closePrices: await readPrices(), halted, delisted });
	}
	return market;
}

/** Price change from the fill on `today` to the next one, or to the close on the last day. */
function priceReturn(id: string, today: MarketDay, tomorrow: MarketDay | undefined): number {
	const start = today.fillPrices.get(id);
	const end = (tomorrow?.fillPrices ?? today.closePrices).get(id);
	if (start === undefined || end === undefined) {
		return 0;
	}
	const isSettled = tomorrow?.delisted.has(id) ?? false;
	return (isSettled ? SETTLEMENT_PRICE_RATE.times(end).toNumber() : end) / start - 1;
}

/** Fees, spread and slippage by day, in the quote asset. */
function costsByDay({ fills }: AccountHistory): Map<number, number> {
	const costs = new Map<number, number>();
	for (const { time, fee, slippage } of fills) {
		const day = Math.floor(time / DAY_MS) * DAY_MS;
		costs.set(day, (costs.get(day) ?? 0) + fee.plus(slippage).toNumber());
	}
	return costs;
}

/**
 * Prepares a run without a delay for the comparison with random timing. A day without a decision
 * keeps the newest one, without the instruments that were delisted since. Prices are those of the
 * engine, and an instrument that is settled falls to its settlement price.
 */
export async function createTimingDays(
	dataset: Dataset,
	decisions: ReadonlyArray<DailyDecision>,
	history: AccountHistory,
): Promise<Array<TimingDay>> {
	const instrumentIds = [
		...new Set(decisions.flatMap(({ instruments }) => [...instruments.keys()])),
	];
	const market = await replayMarket(
		dataset,
		instrumentIds,
		history.days.map(({ day }) => day),
	);
	const byDay = new Map(decisions.map(({ day, instruments }) => [day, instruments]));
	let newest: DailyDecision["instruments"] = new Map();
	const decided = history.days.map(({ day }, index) => {
		newest = byDay.get(day) ?? newest;
		return new Map([...newest].filter(([id]) => !market[index]?.delisted.has(id)));
	});
	const slotsByDay = assignSlots(decided.map((instruments) => [...instruments.keys()]));
	const costs = costsByDay(history);

	return market.map((today, index) => {
		const { day = 0, decisionEquity = 0 } = history.days[index] ?? {};
		const cost = costs.get(day) ?? 0;
		return {
			slots: (slotsByDay[index] ?? []).map((id) => {
				const decision = id === null ? undefined : decided[index]?.get(id);
				return id === null || !decision
					? null
					: {
							instrumentId: id,
							isHalted: today.halted.has(id),
							...decision,
							priceReturn: priceReturn(id, today, market[index + 1]),
						};
			}),
			cost: cost / (decisionEquity + cost),
		};
	});
}

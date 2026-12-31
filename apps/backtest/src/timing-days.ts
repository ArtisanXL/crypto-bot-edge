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

type CoinDecision = Pick<SlotDay, "longShare" | "fullWeight">;

export interface DailyDecision {
	/** Day on which the decision is traded, UTC epoch ms at 00:00 UTC. */
	day: number;
	/** Every coin of the universe by id, from the highest to the lowest volume when it was selected. */
	coins: ReadonlyMap<string, CoinDecision>;
}

/**
 * Wraps a trend basket with `modelCount` trend models per coin so that a run without a delay adds
 * each of its decisions to `decisions`. The decisions themselves do not change. The full weight is
 * that of the volatility-sized basket. A coin without its newest candle keeps its last one.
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
				const previous = decisions.at(-1)?.coins;
				const describeCoin = (id: string): CoinDecision => ({
					longShare: (decision.longModelCounts?.get(id) ?? 0) / modelCount,
					fullWeight:
						(input.candles.has(id) ? fullWeights.get(id) : previous?.get(id)?.fullWeight) ?? 0,
				});
				decisions.push({
					day: input.candleOpenTime + DAY_MS,
					coins: new Map(input.universe.map((id) => [id, describeCoin(id)])),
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

/** The newest decision for each day. Coins that were delisted since then are left out. */
function decisionsByDay(
	decisions: ReadonlyArray<DailyDecision>,
	days: ReadonlyArray<number>,
	isDelisted: (instrumentId: string, day: number) => boolean,
): Array<DailyDecision["coins"]> {
	const byDay = new Map(decisions.map(({ day, coins }) => [day, coins]));
	let newest: DailyDecision["coins"] = new Map();
	return days.map((day) => {
		newest = byDay.get(day) ?? newest;
		return new Map([...newest].filter(([id]) => !isDelisted(id, day)));
	});
}

/**
 * Prepares a run without a delay for the comparison with random timing. Prices are those of the
 * engine: the fill price at 00:35 UTC, or the last known price of a halted coin, a close
 * included. The last day ends at its close. A coin that is settled falls to its settlement price.
 */
export async function createTimingDays(
	dataset: Dataset,
	decisions: ReadonlyArray<DailyDecision>,
	history: AccountHistory,
): Promise<Array<TimingDay>> {
	let now = 0;
	const marketData = new RecordedMarketData(toRecordedInstruments(dataset, "0"), {
		now: () => now,
	});
	const isDelisted = (instrumentId: string, day: number) => {
		now = day + FILL_OFFSET_MS;
		return marketData.isDelisted(instrumentId);
	};
	const days = history.days.map(({ day }) => day);
	const coinsByDay = decisionsByDay(decisions, days, isDelisted);
	const slotsByDay = assignSlots(coinsByDay.map((coins) => [...coins.keys()]));
	const instrumentIds = [...new Set(coinsByDay.flatMap((coins) => [...coins.keys()]))];

	const lastPrices = new Map<string, number>();
	const readPrices = async (time: number): Promise<ReadonlyMap<string, number>> => {
		now = time;
		for (const quote of await marketData.getQuotes(instrumentIds)) {
			lastPrices.set(quote.instrumentId, midPrice(quote).toNumber());
		}
		return new Map(lastPrices);
	};
	const fillPrices: Array<ReadonlyMap<string, number>> = [];
	let closes: ReadonlyMap<string, number> = new Map();
	for (const day of days) {
		fillPrices.push(await readPrices(day + FILL_OFFSET_MS));
		closes = await readPrices(day + VALUATION_OFFSET_MS);
	}

	const costs = new Map<number, number>();
	for (const { time, fee, slippage } of history.fills) {
		const day = Math.floor(time / DAY_MS) * DAY_MS;
		costs.set(day, (costs.get(day) ?? 0) + fee.plus(slippage).toNumber());
	}

	return history.days.map(({ day, decisionEquity }, index) => {
		const nextDay = days[index + 1];
		const priceReturn = (id: string) => {
			const start = fillPrices[index]?.get(id);
			const end = (fillPrices[index + 1] ?? closes).get(id);
			if (start === undefined || end === undefined) {
				return 0;
			}
			const isSettled = nextDay !== undefined && isDelisted(id, nextDay);
			return (isSettled ? SETTLEMENT_PRICE_RATE.times(end).toNumber() : end) / start - 1;
		};
		const cost = costs.get(day) ?? 0;
		return {
			slots: (slotsByDay[index] ?? []).map((id) => {
				const coin = id === null ? undefined : coinsByDay[index]?.get(id);
				return id === null || !coin
					? null
					: { instrumentId: id, ...coin, priceReturn: priceReturn(id) };
			}),
			cost: cost / (decisionEquity + cost),
		};
	});
}

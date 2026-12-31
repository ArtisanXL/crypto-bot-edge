import {
	DAY_MS,
	selectUniverse,
	TREND_BASKET_UNIVERSE_RULE as RULE,
	utcDay,
} from "@crypto-bot-edge/core";
import { findMissingDays, monthsBetween } from "./archive-coverage.ts";
import type { MissingDays } from "./archive-coverage.ts";
import type { Dataset } from "./dataset.ts";

type Instruments = Dataset["instruments"];

const BITCOIN = "BTC-USDT";

export interface FillGap extends MissingDays {
	instrumentId: string;
}

/** Both days are included, as `YYYY-MM-DD` in UTC. */
export interface DayRange {
	firstDay: string;
	lastDay: string;
}

/**
 * Days on which a run over `period` may need fill prices, by instrument id. It covers every
 * instrument that the monthly rule selects at the start of any month of the period, and Bitcoin
 * for the baselines. The range starts with the listing and ends with the last daily candle, or
 * with the last selection when that is later. For Bitcoin it always ends with the period.
 */
export function findFillRanges(instruments: Instruments, period: DayRange): Map<string, DayRange> {
	const candidates = instruments.map(({ id, listedAt, candles }) => ({
		instrumentId: id,
		marketType: "spot" as const,
		baseAsset: id.slice(0, id.lastIndexOf(`-${RULE.quoteAsset}`)),
		quoteAsset: RULE.quoteAsset,
		listedAt,
		dailyQuoteVolumes: candles.map(([openTime, , , , , , quoteVolume]) => ({
			openTime,
			quoteVolume,
		})),
	}));
	const lastNeeded = new Map<string, string>();
	for (const month of monthsBetween(period.firstDay, period.lastDay)) {
		const monthStart = `${month}-01`;
		const { universe } = selectUniverse(candidates, Date.parse(monthStart), RULE);
		for (const id of universe) {
			lastNeeded.set(id, monthStart > period.firstDay ? monthStart : period.firstDay);
		}
	}
	lastNeeded.set(BITCOIN, period.lastDay);

	const byId = new Map(instruments.map((instrument) => [instrument.id, instrument]));
	return new Map(
		[...lastNeeded.keys()].toSorted().map((id) => {
			const instrument = byId.get(id);
			const listedOn = utcDay(instrument?.listedAt ?? 0);
			const lastCandle = utcDay(instrument?.candles.at(-1)?.[0] ?? 0);
			const needed = lastNeeded.get(id) ?? "";
			return [
				id,
				{
					firstDay: listedOn > period.firstDay ? listedOn : period.firstDay,
					lastDay: lastCandle > needed ? lastCandle : needed,
				},
			];
		}),
	);
}

/** Reports the days of each range on which the instrument has no trades in the fill window. */
export function findFillGaps(
	instruments: Instruments,
	ranges: ReadonlyMap<string, DayRange>,
): Array<FillGap> {
	const byId = new Map(instruments.map((instrument) => [instrument.id, instrument]));
	return [...ranges].flatMap(([instrumentId, { firstDay, lastDay }]) => {
		const volumes = byId.get(instrumentId)?.fillVolumes ?? [];
		const days = new Set(volumes.map(([openTime]) => Math.floor(openTime / DAY_MS) * DAY_MS));
		return findMissingDays([
			Date.parse(firstDay) - DAY_MS,
			...days,
			Date.parse(lastDay) + DAY_MS,
		]).map((gap) => ({ instrumentId, ...gap }));
	});
}

import { DAY_MS, utcDay } from "@crypto-bot-edge/core";
import type { ArchiveCandle } from "./archive.ts";
import type { Dataset } from "./dataset.ts";

type Instrument = Dataset["instruments"][number];

/** Longest run of missing days, in days, after which a pair is still the same instrument. */
const MAX_MISSING_DAYS = 7;
const QUOTE_ASSET = "USDT";

/** The smallest power of ten that every value is a multiple of, at most 1. */
function smallestStep(values: ReadonlyArray<string>): string {
	const decimals = values.map((value) => (value.split(".")[1] ?? "").replace(/0+$/u, "").length);
	const most = decimals.reduce((left, right) => Math.max(left, right), 0);
	return most === 0 ? "1" : `0.${"1".padStart(most, "0")}`;
}

function tradedInOrder(candles: ReadonlyArray<ArchiveCandle>): Array<ArchiveCandle> {
	return candles
		.filter(({ trades }) => trades > 0)
		.toSorted((left, right) => left.openTime - right.openTime);
}

function toInstrument(id: string, listedAt: number, candles: Array<ArchiveCandle>): Instrument {
	return {
		id,
		listedAt,
		tickSize: smallestStep(
			candles.flatMap(({ open, high, low, close }) => [open, high, low, close]),
		),
		lotSize: smallestStep(candles.map(({ baseVolume }) => baseVolume)),
		candles: candles.map((candle) => [
			candle.openTime,
			Number(candle.open),
			Number(candle.high),
			Number(candle.low),
			Number(candle.close),
			Number(candle.baseVolume),
			Number(candle.quoteVolume),
		]),
		fillVolumes: [],
	};
}

/**
 * Turns the daily candles of one USDT pair into instruments. Days without trades count as missing.
 * More than seven missing days in a row, or the UTC day `reusedOn` on which the ticker started
 * trading a different asset, start a new instrument whose id ends in its listing date.
 * The archive has no tick and lot sizes, so they are the finest steps seen in the candles.
 */
export function toInstruments(
	symbol: string,
	candles: ReadonlyArray<ArchiveCandle>,
	reusedOn: string | undefined,
): Array<Instrument> {
	const reusedAt = reusedOn === undefined ? Infinity : Date.parse(reusedOn);
	const traded = tradedInOrder(candles);
	const groups: Array<Array<ArchiveCandle>> = [];
	let previous = -Infinity;
	for (const candle of traded) {
		const missingDays = (candle.openTime - previous) / DAY_MS - 1;
		const isReused = previous < reusedAt && candle.openTime >= reusedAt;
		if (missingDays > MAX_MISSING_DAYS || isReused) {
			groups.push([]);
		}
		groups.at(-1)?.push(candle);
		previous = candle.openTime;
	}
	const base = `${symbol.slice(0, -QUOTE_ASSET.length)}-${QUOTE_ASSET}`;
	return groups.map((group, index) => {
		const listedAt = group[0]?.openTime ?? 0;
		return toInstrument(index === 0 ? base : `${base}:${utcDay(listedAt)}`, listedAt, group);
	});
}

/** Turns 5-minute candles into the volumes of a dataset. Candles without trades are left out. */
export function toFillVolumes(candles: ReadonlyArray<ArchiveCandle>): Instrument["fillVolumes"] {
	return tradedInOrder(candles).map(({ openTime, baseVolume, quoteVolume }) => [
		openTime,
		baseVolume,
		quoteVolume,
	]);
}

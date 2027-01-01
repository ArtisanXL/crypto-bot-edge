import type { CandidateList, UniverseCandidate } from "@crypto-bot-edge/core";
import {
	DAY_MS,
	Decimal,
	selectUniverse,
	TREND_BASKET_UNIVERSE_RULE,
	utcMonthStart,
} from "@crypto-bot-edge/core";
import type { RecordedInstrument } from "@crypto-bot-edge/exchanges";
import { MAX_MISSING_CANDLES } from "@crypto-bot-edge/exchanges";
import { z } from "zod";

export const BITCOIN = "BTC-USDT";

const time = z.int().positive();
const price = z.number().positive();
const volume = z.string().regex(/^\d+(\.\d+)?$/u, "Expected a plain decimal string");
const step = volume.refine((value) => Number(value) > 0, "Expected a positive step");

/** `[openTime, open, high, low, close, baseVolume, quoteVolume]`, opening at 00:00 UTC. */
const dailyCandleSchema = z
	.tuple([time, price, price, price, price, z.number().min(0), z.number().min(0)])
	.refine(([openTime]) => openTime % DAY_MS === 0, "A daily candle must open at 00:00 UTC");

/** `[openTime, baseVolume, quoteVolume]` of a 5-minute candle. */
const fillVolumeSchema = z.tuple([time, volume, volume]);

function isOrdered(rows: ReadonlyArray<readonly [number, ...Array<unknown>]>): boolean {
	return rows.every((row, index) => index === 0 || row[0] > (rows[index - 1]?.[0] ?? 0));
}

/**
 * Recorded prices. Times are UTC epoch ms, prices are in the quote asset, and days without a
 * candle are left out. A `fixture` holds made-up prices; an `archive` holds real ones.
 */
export const datasetSchema = z.strictObject({
	kind: z.enum(["fixture", "archive"]),
	source: z.string().min(1),
	instruments: z
		.array(
			z.strictObject({
				id: z.string().min(1),
				/** Start of the first UTC day with trades, epoch ms. */
				listedAt: time,
				tickSize: step,
				lotSize: step,
				candles: z.array(dailyCandleSchema).min(1).refine(isOrdered, "Candles are out of order"),
				fillVolumes: z.array(fillVolumeSchema).refine(isOrdered, "Volumes are out of order"),
			}),
		)
		.min(1),
});
export type Dataset = z.output<typeof datasetSchema>;

/** `orderMinimum` is the smallest order value for every instrument, in the quote asset. */
export function toRecordedInstruments(
	dataset: Dataset,
	orderMinimum: string,
): Array<RecordedInstrument> {
	return dataset.instruments.map((item) => ({
		id: item.id,
		marketType: "spot",
		tickSize: new Decimal(item.tickSize),
		lotSize: new Decimal(item.lotSize),
		minNotional: new Decimal(orderMinimum),
		candles: item.candles.map(([openTime, open, high, low, close, baseVolume]) => ({
			openTime,
			open,
			high,
			low,
			close,
			volume: baseVolume,
		})),
		fillVolumes: item.fillVolumes.map(([openTime, baseVolume, quoteVolume]) => ({
			openTime,
			baseVolume,
			quoteVolume,
		})),
	}));
}

/**
 * Lists the instruments that a reselection at `monthStart`, UTC epoch ms, may choose from, with
 * nothing from that time on. An instrument that can no longer return is unavailable. Ids have the
 * form `BASE-QUOTE`, followed by `:` and the listing date when the ticker was used before.
 */
export function listCandidates(
	instruments: Dataset["instruments"],
	monthStart: number,
): CandidateList {
	const recorded = instruments
		.filter(({ listedAt }) => listedAt < monthStart)
		.map(({ id, listedAt, candles }): UniverseCandidate => {
			const [pair = ""] = id.split(":");
			const separator = pair.lastIndexOf("-");
			return {
				instrumentId: id,
				marketType: "spot",
				baseAsset: pair.slice(0, separator),
				quoteAsset: pair.slice(separator + 1),
				listedAt,
				dailyQuoteVolumes: candles
					.filter(([openTime]) => openTime < monthStart)
					.map(([openTime, , , , , , quoteVolume]) => ({ openTime, quoteVolume })),
			};
		});
	const firstMissing = monthStart - (MAX_MISSING_CANDLES + 1) * DAY_MS;
	const isDelisted = ({ dailyQuoteVolumes }: UniverseCandidate) =>
		(dailyQuoteVolumes?.at(-1)?.openTime ?? -Infinity) < firstMissing;
	return {
		candidates: recorded.filter((candidate) => !isDelisted(candidate)),
		unavailable: recorded.filter(isDelisted).map(({ instrumentId }) => instrumentId),
	};
}

/**
 * The universe that the monthly rule selects for the month of `from`, UTC epoch ms, from the
 * highest to the lowest volume. The trend basket starts with the same instruments.
 */
export function selectFirstUniverse(dataset: Dataset, from: number): ReadonlyArray<string> {
	const monthStart = utcMonthStart(from);
	const { candidates } = listCandidates(dataset.instruments, monthStart);
	return selectUniverse(candidates, monthStart, TREND_BASKET_UNIVERSE_RULE).universe;
}

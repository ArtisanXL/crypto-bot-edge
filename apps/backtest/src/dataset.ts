import type { UniverseCandidate, UniverseSource } from "@crypto-bot-edge/core";
import { DAY_MS, Decimal } from "@crypto-bot-edge/core";
import type { RecordedInstrument } from "@crypto-bot-edge/exchanges";
import { z } from "zod";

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

/** Instrument ids have the form `BASE-QUOTE`. */
export function toUniverseCandidates(
	instruments: Dataset["instruments"],
): Array<UniverseCandidate> {
	return instruments.map(({ id, listedAt, candles }) => ({
		instrumentId: id,
		marketType: "spot",
		baseAsset: id.slice(0, id.lastIndexOf("-")),
		quoteAsset: id.slice(id.lastIndexOf("-") + 1),
		listedAt,
		dailyQuoteVolumes: candles.map(([openTime, , , , , , quoteVolume]) => ({
			openTime,
			quoteVolume,
		})),
	}));
}

/** Lists only instruments and volumes from before the month start, so it cannot look ahead. */
export function createUniverseSource({ instruments }: Dataset): UniverseSource {
	const candidates = toUniverseCandidates(instruments);
	return {
		getCandidates: async (monthStart) => ({
			candidates: candidates
				.filter(({ listedAt }) => listedAt < monthStart)
				.map((candidate) => ({
					...candidate,
					dailyQuoteVolumes: candidate.dailyQuoteVolumes.filter(
						({ openTime }) => openTime < monthStart,
					),
				})),
			unavailable: [],
		}),
	};
}

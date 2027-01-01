import { z } from "zod";

const text = z.string().min(1);
const day = z.iso.date();
const count = z.int().min(0);

const extremeMoveSchema = z.strictObject({
	instrumentId: text,
	/** UTC day of the close that moved. */
	day,
	/** `data-error`: the closes before and after cannot be compared, so the move is no return. */
	verdict: z.enum(["real", "data-error"]),
	reason: text,
	source: z.url({ protocol: /^https$/u }).optional(),
});

/** Which dataset the registered run uses, and what its review found. The dataset is not committed. */
export const datasetRecordSchema = z
	.strictObject({
		registration: text,
		sha256: z.string().regex(/^[0-9a-f]{64}$/u),
		downloadedOn: day,
		/** Git commit of the download code. */
		codeVersion: z.string().regex(/^[0-9a-f]{40}$/u),
		firstDay: day,
		lastDay: day,
		pairs: count,
		instruments: count,
		survivorship: z.strictObject({
			/** `incomplete`: a registered delisted pair is absent or ends early, so no pass is possible. */
			status: z.enum(["complete", "incomplete"]),
			checkedOn: day,
			presentPairs: count,
			registeredPairs: count,
		}),
		/** Instruments that the monthly rule selected at least once, and Bitcoin. */
		everSelected: z.array(text).min(1),
		exclusionReview: z.strictObject({ reviewedOn: day, result: text }),
		restoredVolumes: z.array(
			z.strictObject({
				symbol: text,
				interval: z.enum(["1d", "5m"]),
				openTime: z.iso.datetime(),
				published: text,
				restored: text,
			}),
		),
		fillGaps: z.array(z.strictObject({ instrumentId: text, firstMissingDay: day, days: count })),
		extremeMoves: z.array(extremeMoveSchema),
	})
	.refine(
		({ survivorship }) =>
			(survivorship.status === "complete") ===
			(survivorship.presentPairs === survivorship.registeredPairs),
		"The survivorship status contradicts the number of pairs",
	)
	.refine(
		({ extremeMoves }) =>
			new Set(extremeMoves.map((move) => `${move.instrumentId} ${move.day}`)).size ===
			extremeMoves.length,
		"An extreme move is listed twice",
	)
	.refine(
		({ extremeMoves, everSelected }) =>
			extremeMoves.every(
				(move) => move.verdict === "real" || !everSelected.includes(move.instrumentId),
			),
		"A data error in a selected instrument must be corrected before the dataset is recorded",
	);
export type DatasetRecord = z.output<typeof datasetRecordSchema>;

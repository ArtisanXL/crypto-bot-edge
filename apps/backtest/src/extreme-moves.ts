import { utcDay } from "@crypto-bot-edge/core";
import type { Dataset } from "./dataset.ts";

/** A close beyond this multiple of the previous one, in either direction, needs a review. */
const LARGEST_USUAL_FACTOR = 3;

export interface ExtremeMove {
	instrumentId: string;
	/** UTC day of the previous candle, which is more than one day earlier when days are missing. */
	fromDay: string;
	toDay: string;
	/** Closes, in the quote asset. */
	fromClose: number;
	toClose: number;
}

/** Lists moves between neighboring daily closes that are large enough to be bad data. */
export function findExtremeMoves(instruments: Dataset["instruments"]): Array<ExtremeMove> {
	return instruments.flatMap(({ id, candles }) =>
		candles.slice(1).flatMap(([toTime, , , , toClose], index) => {
			const [fromTime, , , , fromClose] = candles[index] ?? [toTime, 0, 0, 0, toClose];
			const isExtreme =
				toClose > LARGEST_USUAL_FACTOR * fromClose || fromClose > LARGEST_USUAL_FACTOR * toClose;
			return isExtreme
				? [
						{
							instrumentId: id,
							fromDay: utcDay(fromTime),
							toDay: utcDay(toTime),
							fromClose,
							toClose,
						},
					]
				: [];
		}),
	);
}

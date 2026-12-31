import { sharpeRatio } from "./metrics.ts";
import { createRandom } from "./random.ts";
import type { Registration } from "./registration.ts";

/** A coin in its slot on one day. */
export interface SlotDay {
	instrumentId: string;
	/** Long models over all models. */
	longShare: number;
	/** Target weight of the coin if all its models were long, as a fraction of equity. */
	fullWeight: number;
	/** Price change from this day's fill to the next one, as a fraction. */
	priceReturn: number;
}

export interface TimingDay {
	/** Null while the slot is empty. A slot that is left out is empty too. */
	slots: ReadonlyArray<SlotDay | null>;
	/** Fees, spread and slippage of the day, as a fraction of equity before them. */
	cost: number;
}

export interface RandomTiming {
	draws: number;
	/** Draws with a Sharpe ratio below that of the strategy. A tie or an undefined ratio beats none. */
	beaten: number;
	/** Of the strategy in the simplified simulator, which also scores the draws. */
	simplifiedSharpe: number | null;
	/** Of the same run in the engine. */
	engineSharpe: number | null;
	/** Simplified minus engine. Null when either is undefined. */
	sharpeGap: number | null;
	note: string;
}

const NOTE =
	"The draws are shifted copies of one strategy and overlap, so they are correlated. The number of beaten draws is a fixed hurdle and gives no significance level.";

/**
 * Sharpe ratio of a simplified account in which every day has the long shares and the cost of the
 * day `shift` days later, starting over after the last day. A share applies to the coin that
 * held the slot on the day itself, at its own weight and return, and to nothing in an empty slot.
 * The account rebalances to its weights every day, without order minimums, drift band or limits.
 */
export function scoreShift(days: ReadonlyArray<TimingDay>, shift: number): number | null {
	return sharpeRatio(
		days.map(({ slots }, index) => {
			const source = days[(index + shift) % days.length];
			return slots.reduce(
				(total, slot, position) =>
					total +
					(slot
						? (source?.slots[position]?.longShare ?? 0) * slot.fullWeight * slot.priceReturn
						: 0),
				-(source?.cost ?? 0),
			);
		}),
	);
}

/**
 * Draws shifts in days, without repeats, from `minShiftDays` to `dayCount - minShiftDays`. Null when
 * the period has fewer possible shifts than draws.
 */
export function drawShifts(
	dayCount: number,
	{ draws, minShiftDays }: Pick<Registration["randomTiming"], "draws" | "minShiftDays">,
	seed: number,
): Array<number> | null {
	const count = dayCount - 2 * minShiftDays + 1;
	if (count < draws) {
		return null;
	}
	const random = createRandom(seed);
	const shifts = Array.from({ length: count }, (_, index) => minShiftDays + index);
	return Array.from({ length: draws }, () => {
		const [shift = 0] = shifts.splice(Math.floor(random() * shifts.length), 1);
		return shift;
	});
}

/** Null when the period is too short for the registered number of draws. */
export function compareWithRandomTiming(
	days: ReadonlyArray<TimingDay>,
	settings: Pick<Registration["randomTiming"], "draws" | "minShiftDays">,
	seed: number,
	engineSharpe: number | null,
): RandomTiming | null {
	const shifts = drawShifts(days.length, settings, seed);
	if (!shifts) {
		return null;
	}
	const simplifiedSharpe = scoreShift(days, 0);
	const beaten = shifts.filter((shift) => {
		const score = scoreShift(days, shift);
		return simplifiedSharpe !== null && score !== null && simplifiedSharpe > score;
	}).length;
	return {
		draws: shifts.length,
		beaten,
		simplifiedSharpe,
		engineSharpe,
		sharpeGap:
			simplifiedSharpe === null || engineSharpe === null ? null : simplifiedSharpe - engineSharpe,
		note: NOTE,
	};
}

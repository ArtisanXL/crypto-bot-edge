import { sharpeRatio } from "./metrics.ts";
import { createRandom } from "./random.ts";
import type { Registration } from "./registration.ts";

export type ShiftSettings = Pick<Registration["randomTiming"], "draws" | "minShiftDays">;

/** A coin in its slot on one day. */
export interface SlotDay {
	instrumentId: string;
	/** Whether the coin could not be traded at this day's fill. */
	isHalted: boolean;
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
 * Long shares by slot and day. While a slot is empty it keeps its last share, and before it was ever
 * filled it has its first one, so that an empty slot never takes a shifted version out of the market.
 */
function longSharesBySlot(days: ReadonlyArray<TimingDay>): Array<Array<number>> {
	const slotCount = Math.max(0, ...days.map(({ slots }) => slots.length));
	return Array.from({ length: slotCount }, (_, position) => {
		const first = days.find(({ slots }) => slots[position])?.slots[position];
		let share = first?.longShare ?? 0;
		return days.map(({ slots }) => {
			share = slots[position]?.longShare ?? share;
			return share;
		});
	});
}

/**
 * Returns the Sharpe ratio of a simplified account by shift, in whole days from 0. Every day has the
 * long shares and the cost of the day `shift` days later, starting over after the last day. A share
 * applies to the coin that holds the slot on the day itself, at its own weight and return.
 *
 * The account rebalances to its weights every day, without order minimums, drift band or limits. A
 * halted coin keeps the weight it had the day before, which is zero for an entrant.
 */
export function createShiftScorer(
	days: ReadonlyArray<TimingDay>,
): (shift: number) => number | null {
	const longShares = longSharesBySlot(days);
	return (shift) => {
		const returns = days.map((_, index) => -(days[(index + shift) % days.length]?.cost ?? 0));
		for (const [position, shares] of longShares.entries()) {
			let heldId: string | undefined;
			let weight = 0;
			for (const [index, { slots }] of days.entries()) {
				const slot = slots[position];
				if (slot && !slot.isHalted) {
					weight = (shares[(index + shift) % days.length] ?? 0) * slot.fullWeight;
				} else if (slot?.instrumentId !== heldId) {
					weight = 0;
				}
				heldId = slot?.instrumentId;
				returns[index] = (returns[index] ?? 0) + (slot ? weight * slot.priceReturn : 0);
			}
		}
		return sharpeRatio(returns);
	};
}

/**
 * Draws shifts in days, without repeats, from `minShiftDays` to `dayCount - minShiftDays`. Null when
 * the period has fewer possible shifts than draws.
 */
export function drawShifts(
	dayCount: number,
	{ draws, minShiftDays }: ShiftSettings,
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
	settings: ShiftSettings,
	seed: number,
	engineSharpe: number | null,
): RandomTiming | null {
	const shifts = drawShifts(days.length, settings, seed);
	if (!shifts) {
		return null;
	}
	const scoreShift = createShiftScorer(days);
	const simplifiedSharpe = scoreShift(0);
	const beaten = shifts.filter((shift) => {
		const score = scoreShift(shift);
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

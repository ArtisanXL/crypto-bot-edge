/** Mulberry32: a small seeded generator, uniform in [0, 1). */
export function createRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d_2b_79_f5) >>> 0;
		let value = Math.imul(state ^ (state >>> 15), state | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
	};
}

export interface TimingTestInput {
	/** Target weight by day and instrument. Held from that day's open to the next day's open. */
	weights: ReadonlyArray<ReadonlyArray<number>>;
	/** Open-to-open return by day and instrument, as a fraction. */
	returns: ReadonlyArray<ReadonlyArray<number>>;
	/** Cost of one unit of turnover, as a fraction. */
	costRate: number;
	draws: number;
	seed: number;
}

/** Net return of a weight schedule that starts `shift` days into its own history and wraps. */
function shiftedReturn(input: TimingTestInput, shift: number): number {
	const { weights, returns, costRate } = input;
	let equity = 1;
	let held: ReadonlyArray<number> = [];
	for (let day = 0; day < weights.length; day++) {
		const target = weights[(day + shift) % weights.length] ?? [];
		let gross = 0;
		let turnover = 0;
		for (let index = 0; index < target.length; index++) {
			const weight = target[index] ?? 0;
			gross += weight * (returns[day]?.[index] ?? 0);
			turnover += Math.abs(weight - (held[index] ?? 0));
		}
		equity *= (1 - turnover * costRate) * (1 + gross);
		held = target;
	}
	return equity - 1;
}

/**
 * Asks whether the entry dates matter. All coins shift together, so each draw keeps the exposure,
 * the turnover and the way coins move as one. Uses a simplified float simulation for the strategy
 * and for the draws, so its return differs slightly from the engine's.
 */
export function runTimingTest(input: TimingTestInput) {
	const random = createRandom(input.seed);
	const days = input.weights.length;
	const actual = shiftedReturn(input, 0);
	const draws = Array.from({ length: input.draws }, () =>
		shiftedReturn(input, 1 + Math.floor(random() * (days - 1))),
	).toSorted((left, right) => left - right);
	return {
		netReturn: actual,
		beatenShare: draws.filter((value) => value < actual).length / draws.length,
		medianDraw: draws[Math.floor(draws.length / 2)] ?? Number.NaN,
	};
}

import type { OkxMeasurement } from "@crypto-bot-edge/exchanges";

/** One tick, as it is stored. The last two fields exist only for an account that reads OKX. */
export interface TickRecord extends Partial<OkxMeasurement> {
	/** When it ended, UTC epoch ms. */
	time: number;
	error: string | null;
	/**
	 * Whether it finished without an error and with fresh prices. Absent in a last tick that was saved
	 * before this was tracked.
	 */
	isGood?: boolean;
}

/** How well the stored ticks could read prices. */
export interface DataQuality {
	/** End of the oldest tick that is included, UTC epoch ms. Null without one. */
	since: number | null;
	tickCount: number;
	goodTickCount: number;
	requests: OkxMeasurement["requests"];
	/** Refused requests as a fraction of all. Null without a request. */
	refusedShare: number | null;
	/** Age of the quotes when they arrived, by instrument id. */
	quoteAges: Record<string, QuoteAges>;
}

export interface QuoteAges {
	sampleCount: number;
	medianMs: number;
	maxMs: number;
	/** Fraction of the samples that were too old to trade at. */
	staleShare: number;
}

function summarizeAges(ages: ReadonlyArray<number>, maxQuoteAgeMs: number): QuoteAges {
	const sorted = ages.toSorted((a, b) => a - b);
	const staleCount = ages.filter((age) => Math.abs(age) > maxQuoteAgeMs).length;
	return {
		sampleCount: ages.length,
		medianMs: sorted[Math.floor((sorted.length - 1) / 2)] ?? 0,
		maxMs: sorted.at(-1) ?? 0,
		staleShare: staleCount / ages.length,
	};
}

/** `ticks` can be in any order. */
export function summarizeTicks(
	ticks: ReadonlyArray<TickRecord>,
	maxQuoteAgeMs: number,
): DataQuality {
	const requests = { sent: 0, refused: 0, failed: 0 };
	const ages = new Map<string, Array<number>>();
	for (const tick of ticks) {
		requests.sent += tick.requests?.sent ?? 0;
		requests.refused += tick.requests?.refused ?? 0;
		requests.failed += tick.requests?.failed ?? 0;
		for (const [id, age] of Object.entries(tick.quoteAgesMs ?? {})) {
			const known = ages.get(id);
			if (known) {
				known.push(age);
			} else {
				ages.set(id, [age]);
			}
		}
	}
	return {
		since: ticks.length > 0 ? Math.min(...ticks.map(({ time }) => time)) : null,
		tickCount: ticks.length,
		goodTickCount: ticks.filter(({ isGood }) => isGood).length,
		requests,
		refusedShare: requests.sent > 0 ? requests.refused / requests.sent : null,
		quoteAges: Object.fromEntries(
			[...ages].map(([id, values]) => [id, summarizeAges(values, maxQuoteAgeMs)]),
		),
	};
}

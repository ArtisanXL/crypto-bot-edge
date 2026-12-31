import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import type { Registration } from "../src/registration.ts";
import { parseRegistration } from "../src/registration.ts";

const text = readFileSync(new URL("../registrations/trend-basket.json", import.meta.url), "utf8");

function parseChanged(change: (registration: Registration) => object) {
	return () => parseRegistration(JSON.stringify(change(parseRegistration(text))));
}

describe("the trend basket registration", () => {
	it("fixes the values that the spec sets", () => {
		const registration = parseRegistration(text);
		expect(registration).toMatchObject({
			period: { firstDay: "2021-01-01", lastDay: "2026-12-31" },
			initialCash: { value: "1000" },
			costPerSide: { deciding: 0.002, informational: [0.001, 0.004] },
			seed: { value: 1 },
			randomTiming: { draws: 1000, minShiftDays: 90 },
			bootstrap: { draws: 1000, blockDays: 20 },
			deflatedSharpe: { trialCounts: [3, 10, 50, 100] },
			criteria: {
				maxDrawdown: { value: 0.2 },
				minBeatenDraws: { value: 950 },
				recentPeriodFrom: { value: "2025-04-01" },
				maxInstrumentProfitShare: { value: 0.5 },
				minDelayedSharpeShare: { value: 0.5 },
			},
		});
		expect(registration.changePolicy).toContain("may change after the first run on real data");
	});

	it("is refused when any top-level part is missing", () => {
		const registration = parseRegistration(text);
		for (const missing of Object.keys(registration)) {
			const rest = Object.entries(registration).filter(([key]) => key !== missing);
			expect(() => parseRegistration(JSON.stringify(Object.fromEntries(rest))), missing).toThrow();
		}
	});

	it.each([
		["an unknown field", (it: Registration) => ({ ...it, note: "" })],
		["a value without a reason", (it: Registration) => ({ ...it, seed: { value: 1, reason: "" } })],
		[
			"a range instead of one value",
			(it: Registration) => ({ ...it, orderMinimum: { value: ["5", "10"], reason: "Range" } }),
		],
		[
			"a period that ends before it starts",
			(it: Registration) => ({ ...it, period: { ...it.period, lastDay: "2020-12-31" } }),
		],
		[
			"a cost below the fee",
			(it: Registration) => ({ ...it, costPerSide: { ...it.costPerSide, deciding: 0.0005 } }),
		],
		[
			"more required wins than draws",
			(it: Registration) => ({ ...it, randomTiming: { ...it.randomTiming, draws: 900 } }),
		],
		[
			"fewer than ten delisted pairs",
			(it: Registration) => ({ ...it, delistedPairs: it.delistedPairs.slice(0, 9) }),
		],
		[
			"a delisted pair listed twice",
			(it: Registration) => ({
				...it,
				delistedPairs: [...it.delistedPairs, ...it.delistedPairs.slice(0, 1)],
			}),
		],
		[
			"a ticker reused before it stopped trading",
			(it: Registration) => ({
				...it,
				delistedPairs: it.delistedPairs.map((pair) => ({ ...pair, tickerReusedOn: "2021-01-01" })),
			}),
		],
	])("is refused with %s", (_name, change) => {
		expect(parseChanged(change)).toThrow();
	});

	it("is refused when it is not JSON", () => {
		expect(() => parseRegistration("{")).toThrow();
	});
});

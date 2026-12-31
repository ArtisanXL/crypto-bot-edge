import { expect, it } from "vite-plus/test";
import { lastClosedOpenTime } from "../src/index.ts";

it("returns only candles that are already closed", () => {
	const midnight = Date.UTC(2026, 0, 2);
	expect(lastClosedOpenTime(midnight, "1d")).toBe(Date.UTC(2026, 0, 1));
	expect(lastClosedOpenTime(midnight - 1, "1d")).toBe(Date.UTC(2025, 11, 31));
	expect(lastClosedOpenTime(Date.UTC(2026, 0, 2, 9, 30), "4h")).toBe(Date.UTC(2026, 0, 2, 4));
});

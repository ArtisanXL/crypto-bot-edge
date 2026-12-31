import { readFileSync } from "node:fs";
import { fetchArchiveFile } from "./archive.ts";
import { checkPair } from "./archive-coverage.ts";
import { parseRegistration } from "./registration.ts";

const registration = parseRegistration(
	readFileSync(new URL("../registrations/trend-basket.json", import.meta.url), "utf8"),
);
const { delistedPairs, period } = registration;
const pairs = await Promise.all(
	delistedPairs.map(async (pair) =>
		checkPair(pair, period.firstDay, async (path) => fetchArchiveFile(path)),
	),
);
const isComplete = pairs.every((pair) => pair.status === "present");
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), isComplete, pairs }, null, 2));
process.exitCode = pairs.some((pair) => pair.status === "error") ? 1 : 0;

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { downloadDataset } from "./download.ts";
import { parseRegistration } from "./registration.ts";

const { period, delistedPairs } = parseRegistration(
	readFileSync(new URL("../registrations/trend-basket.json", import.meta.url), "utf8"),
);
const { values } = parseArgs({
	options: {
		cache: {
			type: "string",
			default: fileURLToPath(new URL("../data/archive", import.meta.url)),
		},
		output: {
			type: "string",
			default: fileURLToPath(new URL("../data/dataset.json", import.meta.url)),
		},
		"last-day": { type: "string", default: period.lastDay },
	},
});
const lastDay = values["last-day"];
if (!/^\d{4}-\d{2}-\d{2}$/u.test(lastDay) || Number.isNaN(Date.parse(lastDay))) {
	throw new TypeError("Usage: download [--cache DIR] [--output FILE] [--last-day YYYY-MM-DD]");
}

const summary = await downloadDataset({
	cacheDirectory: values.cache,
	output: values.output,
	firstDay: period.firstDay,
	lastDay,
	reusedTickers: new Map(
		delistedPairs.flatMap((pair) =>
			pair.tickerReusedOn === null ? [] : [[pair.symbol, pair.tickerReusedOn] as const],
		),
	),
	onProgress: (finished, total, interval) => {
		if (finished % 25 === 0 || finished === total) {
			console.error(`${interval} candles: ${finished} of ${total}`);
		}
	},
});
console.log(JSON.stringify({ output: values.output, ...summary }, null, 2));

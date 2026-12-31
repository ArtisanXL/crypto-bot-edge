import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DAY_MS } from "@crypto-bot-edge/core";
import { datasetSchema } from "./dataset.ts";
import { readCommittedRun } from "./registered-run.ts";
import { parseRegistration } from "./registration.ts";
import { createReport } from "./report.ts";

const { values } = parseArgs({
	options: {
		data: {
			type: "string",
			default: fileURLToPath(new URL("../fixtures/made-up-trends.json", import.meta.url)),
		},
		from: { type: "string" },
		days: { type: "string" },
	},
});

const file = readFileSync(values.data);
const dataset = datasetSchema.parse(JSON.parse(file.toString("utf8")));
const registration = parseRegistration(
	readFileSync(new URL("../registrations/trend-basket.json", import.meta.url), "utf8"),
);
const { firstDay, lastDay } = registration.period;
const defaults =
	dataset.kind === "fixture"
		? { from: "2024-07-01", days: 365 }
		: { from: firstDay, days: (Date.parse(lastDay) - Date.parse(firstDay)) / DAY_MS + 1 };
const from = Date.parse(`${values.from ?? defaults.from}T00:00:00Z`);
const days = Number(values.days ?? defaults.days);
if (!Number.isFinite(from) || !Number.isInteger(days)) {
	throw new TypeError("Usage: pnpm backtest [--data FILE] [--from YYYY-MM-DD] [--days N]");
}

const report = await createReport({
	dataset,
	datasetSha256: createHash("sha256").update(file).digest("hex"),
	registration,
	committed: readCommittedRun(fileURLToPath(new URL("..", import.meta.url))),
	from,
	to: from + days * DAY_MS,
});
console.log(JSON.stringify(report, null, 2));

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DAY_MS } from "@crypto-bot-edge/core";
import { datasetSchema } from "./dataset.ts";
import { parseRegistration } from "./registration.ts";
import { createReport } from "./report.ts";

const { values } = parseArgs({
	options: {
		data: {
			type: "string",
			default: fileURLToPath(new URL("../fixtures/made-up-trends.json", import.meta.url)),
		},
		from: { type: "string", default: "2024-07-01" },
		days: { type: "string", default: "365" },
	},
});

function git(...args: Array<string>): string {
	return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const from = Date.parse(`${values.from}T00:00:00Z`);
const days = Number(values.days);
if (!Number.isFinite(from) || !Number.isInteger(days)) {
	throw new TypeError("Usage: pnpm backtest [--data FILE] [--from YYYY-MM-DD] [--days N]");
}

const file = readFileSync(values.data);
const dataset = datasetSchema.parse(JSON.parse(file.toString("utf8")));
const registrationFile = new URL("../registrations/trend-basket.json", import.meta.url);
const report = await createReport({
	dataset,
	datasetSha256: createHash("sha256").update(file).digest("hex"),
	codeVersion: git("rev-parse", "HEAD") + (git("status", "--porcelain") ? "-dirty" : ""),
	registration: parseRegistration(readFileSync(registrationFile, "utf8")),
	from,
	to: from + days * DAY_MS,
});
console.log(JSON.stringify(report, null, 2));

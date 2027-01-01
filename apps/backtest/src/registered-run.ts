import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { DAY_MS } from "@crypto-bot-edge/core";
import { z } from "zod";
import type { Dataset } from "./dataset.ts";
import type { Registration } from "./registration.ts";
import { parseRegistration } from "./registration.ts";

const REGISTRATION = "registrations/trend-basket.json";
/** Which dataset the registered run uses. Committed once the dataset is final and reviewed. */
const DATASET_RECORD = "registrations/trend-basket-dataset.json";

/** The record holds more than this, for the reader. */
const datasetRecordSchema = z.object({
	registration: z.string(),
	sha256: z.string().regex(/^[0-9a-f]{64}$/u),
	/** Both days are included, as `YYYY-MM-DD` in UTC. */
	firstDay: z.iso.date(),
	lastDay: z.iso.date(),
});

/** What git holds at the current commit. */
export interface CommittedRun {
	/** Hash of the commit. */
	commit: string;
	/** Whether any file differs from the commit. Files that git ignores do not count. */
	isDirty: boolean;
	registration: string;
	/** Null when none is committed. */
	datasetRecord: string | null;
}

/** Reads the current commit of the repository that contains `directory`, the backtest package. */
export function readCommittedRun(directory: string): CommittedRun {
	const git = (...args: Array<string>) =>
		execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();
	const commit = git("rev-parse", "HEAD");
	const isRecorded = git("ls-tree", "--name-only", commit, DATASET_RECORD) !== "";
	return {
		commit,
		isDirty: git("status", "--porcelain", "--untracked-files=normal") !== "",
		registration: git("show", `${commit}:./${REGISTRATION}`),
		datasetRecord: isRecorded ? git("show", `${commit}:./${DATASET_RECORD}`) : null,
	};
}

export interface RequestedRun {
	dataset: Pick<Dataset, "kind">;
	/** Hash of the dataset file, in hexadecimal. */
	datasetSha256: string;
	registration: Registration;
	/** The code that runs the backtest, and what real data must match. */
	committed: CommittedRun;
	/** UTC epoch ms at 00:00 UTC, inclusive. */
	from: number;
	/** UTC epoch ms at 00:00 UTC, exclusive. */
	to: number;
}

function refuse(reason: string): never {
	throw new Error(`Real data is refused: ${reason}`);
}

/**
 * Throws unless a run on real data is exactly the committed one: same registration, period and
 * dataset, and no uncommitted change. Made-up data may be used in any way.
 */
export function checkRegisteredRun(run: RequestedRun): void {
	const { dataset, datasetSha256, registration, committed, from, to } = run;
	if (dataset.kind === "fixture") {
		return;
	}
	if (committed.isDirty) {
		refuse("the working tree has uncommitted changes");
	}
	if (!isDeepStrictEqual(registration, parseRegistration(committed.registration))) {
		refuse("the registration differs from the committed one");
	}
	const { firstDay, lastDay } = registration.period;
	if (from !== Date.parse(firstDay) || to !== Date.parse(lastDay) + DAY_MS) {
		refuse(`the period is not the registered one, ${firstDay} to ${lastDay}`);
	}
	if (committed.datasetRecord === null) {
		refuse(`no dataset is recorded in ${DATASET_RECORD}`);
	}
	const record = datasetRecordSchema.parse(JSON.parse(committed.datasetRecord));
	if (record.registration !== registration.id) {
		refuse("the recorded dataset belongs to another registration");
	}
	if (record.firstDay !== firstDay || record.lastDay !== lastDay) {
		refuse("the recorded dataset covers another period");
	}
	if (record.sha256 !== datasetSha256) {
		refuse("the hash of the dataset differs from the recorded one");
	}
}

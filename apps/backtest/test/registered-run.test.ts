import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DAY_MS } from "@crypto-bot-edge/core";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { CommittedRun, RequestedRun } from "../src/registered-run.ts";
import { checkRegisteredRun, readCommittedRun } from "../src/registered-run.ts";
import { parseRegistration } from "../src/registration.ts";

const text = readFileSync(new URL("../registrations/trend-basket.json", import.meta.url), "utf8");
const registration = parseRegistration(text);
const SHA256 = "ab".repeat(32);
const record = {
	registration: "trend-basket",
	sha256: SHA256,
	firstDay: "2021-01-01",
	lastDay: "2026-12-31",
	pairs: 800,
};

const committed: CommittedRun = {
	commit: "abc",
	isDirty: false,
	registration: text,
	datasetRecord: JSON.stringify(record),
};
const registered: RequestedRun = {
	dataset: { kind: "archive" },
	datasetSha256: SHA256,
	registration,
	committed,
	from: Date.UTC(2021, 0, 1),
	to: Date.UTC(2027, 0, 1),
};

describe("a run on real data", () => {
	it("is accepted when it is exactly the committed one", () => {
		expect(() => checkRegisteredRun(registered)).not.toThrow();
	});

	it.each<[string, Partial<RequestedRun>, string]>([
		["the working tree is dirty", { committed: { ...committed, isDirty: true } }, "uncommitted"],
		["the hash differs", { datasetSha256: "cd".repeat(32) }, "hash"],
		[
			"the registration differs",
			{ registration: { ...registration, seed: { value: 2, reason: "Better" } } },
			"registration differs",
		],
		["it starts later", { from: registered.from + DAY_MS }, "period"],
		["it ends earlier", { to: registered.to - DAY_MS }, "period"],
		[
			"no dataset is recorded",
			{ committed: { ...committed, datasetRecord: null } },
			"no dataset is recorded",
		],
		[
			"the recorded dataset ends earlier",
			{
				committed: {
					...committed,
					datasetRecord: JSON.stringify({ ...record, lastDay: "2026-12-30" }),
				},
			},
			"another period",
		],
		[
			"the recorded dataset is for another registration",
			{
				committed: {
					...committed,
					datasetRecord: JSON.stringify({ ...record, registration: "other" }),
				},
			},
			"another registration",
		],
	])("is refused when %s", (_name, change, reason) => {
		expect(() => checkRegisteredRun({ ...registered, ...change })).toThrow(reason);
		const madeUp = { ...registered, ...change, dataset: { kind: "fixture" } } as const;
		expect(() => checkRegisteredRun(madeUp)).not.toThrow();
	});
});

describe("the committed run", () => {
	let root: string;
	let directory: string;
	const git = (...args: Array<string>) =>
		execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
			cwd: root,
			encoding: "utf8",
		}).trim();
	const commitAll = () => {
		git("add", ".");
		git("-c", "commit.gpgsign=false", "commit", "--quiet", "--message", "test");
	};
	const write = (name: string, content: string) =>
		writeFileSync(path.join(directory, "registrations", name), content);

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), "registered-run-"));
		directory = path.join(root, "package");
		mkdirSync(path.join(directory, "registrations"), { recursive: true });
		git("init", "--quiet");
		write("trend-basket.json", "first");
		commitAll();
	});
	afterEach(() => {
		rmSync(root, { recursive: true });
	});

	it("is read from the commit and not from the working tree", () => {
		const clean = { commit: git("rev-parse", "HEAD"), isDirty: false, registration: "first" };
		expect(readCommittedRun(directory)).toEqual({ ...clean, datasetRecord: null });
		write("trend-basket.json", "second");
		write("trend-basket-dataset.json", "record");
		expect(readCommittedRun(directory)).toEqual({ ...clean, isDirty: true, datasetRecord: null });
		commitAll();
		expect(readCommittedRun(directory)).toMatchObject({
			isDirty: false,
			registration: "second",
			datasetRecord: "record",
		});
	});

	it("is dirty with a new file anywhere in the repository", () => {
		writeFileSync(path.join(root, "new.ts"), "");
		expect(readCommittedRun(directory).isDirty).toBe(true);
	});
});

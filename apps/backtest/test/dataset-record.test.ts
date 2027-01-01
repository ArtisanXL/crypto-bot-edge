import { readFileSync } from "node:fs";
import { UNIVERSE_EXCLUSIONS } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import type { DatasetRecord } from "../src/dataset-record.ts";
import { datasetRecordSchema } from "../src/dataset-record.ts";
import { parseRegistration } from "../src/registration.ts";

const read = (name: string) =>
	readFileSync(new URL(`../registrations/${name}.json`, import.meta.url), "utf8");
const record = datasetRecordSchema.parse(JSON.parse(read("trend-basket-dataset")));
const registration = parseRegistration(read("trend-basket"));

const isAccepted = (change: Partial<DatasetRecord>) =>
	datasetRecordSchema.safeParse({ ...record, ...change }).success;

describe("the recorded dataset", () => {
	it("belongs to the registered run and covers its period and delisted pairs", () => {
		expect(record.registration).toBe(registration.id);
		expect(record).toMatchObject({
			firstDay: registration.period.firstDay,
			lastDay: registration.period.lastDay,
			survivorship: { registeredPairs: registration.delistedPairs.length },
		});
	});

	it("never selected an excluded asset", () => {
		const assets = record.everSelected.map((id) => id.split("-")[0] ?? "");
		expect(assets.filter((asset) => UNIVERSE_EXCLUSIONS.assets.has(asset))).toEqual([]);
	});

	it("is refused when a selected instrument has an uncorrected data error", () => {
		const move = { day: "2024-01-01", verdict: "data-error", reason: "Wrong price" } as const;
		expect(isAccepted({ extremeMoves: [{ instrumentId: "OTHER-USDT", ...move }] })).toBe(true);
		expect(isAccepted({ extremeMoves: [{ instrumentId: "BTC-USDT", ...move }] })).toBe(false);
	});

	it("is refused when it claims complete survivorship without every registered pair", () => {
		const { survivorship } = record;
		const presentPairs = survivorship.registeredPairs - 1;
		expect(isAccepted({ survivorship: { ...survivorship, presentPairs } })).toBe(false);
		expect(
			isAccepted({ survivorship: { ...survivorship, presentPairs, status: "incomplete" } }),
		).toBe(true);
	});
});

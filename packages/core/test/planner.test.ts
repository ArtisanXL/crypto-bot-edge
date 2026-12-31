import { describe, expect, it } from "vite-plus/test";
import type { Instrument } from "../src/index.ts";
import { Decimal, planTrades } from "../src/index.ts";

const instrument: Instrument = {
	id: "BTC",
	marketType: "perpetual",
	tickSize: new Decimal("0.1"),
	lotSize: new Decimal("0.001"),
	minNotional: new Decimal(5),
};

function plan(target: number, position: string, overrides: { minTradeWeight?: string } = {}) {
	return planTrades({
		targets: new Map([["BTC", target]]),
		snapshot: {
			equity: new Decimal(1000),
			cash: new Decimal(1000),
			positions: new Map(position === "0" ? [] : [["BTC", new Decimal(position)]]),
		},
		instruments: new Map([["BTC", instrument]]),
		prices: new Map([["BTC", new Decimal(300)]]),
		frozen: new Set(),
		cashBuffer: new Decimal(0),
		minTradeWeight: new Decimal(overrides.minTradeWeight ?? 0),
	}).map((trade) => `${trade.side} ${trade.quantity}${trade.reduceOnly ? " reduce" : ""}`);
}

/** Plans for an account that holds 0.5 BTC and 2 ETH. */
function planPair(input: {
	frozen: Array<string>;
	prices: Record<string, number>;
	targets?: Record<string, number>;
}) {
	return planTrades({
		targets: new Map(Object.entries(input.targets ?? {})),
		snapshot: {
			equity: new Decimal(1000),
			cash: new Decimal(650),
			positions: new Map([
				["BTC", new Decimal("0.5")],
				["ETH", new Decimal(2)],
			]),
		},
		instruments: new Map([
			["BTC", instrument],
			["ETH", { ...instrument, id: "ETH" }],
		]),
		prices: new Map(Object.entries(input.prices).map(([id, price]) => [id, new Decimal(price)])),
		frozen: new Set(input.frozen),
		cashBuffer: new Decimal(0),
		minTradeWeight: new Decimal(0),
	}).map((trade) => `${trade.instrumentId} ${trade.side} ${trade.quantity}`);
}

describe("planTrades", () => {
	it("rounds an opening trade down to the lot size", () => {
		expect(plan(0.2, "0")).toEqual(["buy 0.666"]);
	});

	it("trades only the difference to the current position", () => {
		expect(plan(0.3, "0.5")).toEqual(["buy 0.5"]);
		expect(plan(0.15, "0.8")).toEqual(["sell 0.3 reduce"]);
	});

	it("splits a reversal into a close and an opening trade", () => {
		expect(plan(-0.3, "0.5")).toEqual(["sell 0.5 reduce", "sell 1"]);
	});

	it("closes positions that have no target", () => {
		expect(plan(0, "-0.5")).toEqual(["buy 0.5 reduce"]);
	});

	it("skips trades below the minimum notional", () => {
		expect(plan(0.004, "0")).toEqual([]);
	});

	it("skips small adjustments but never a full close", () => {
		expect(plan(0.3, "0.98", { minTradeWeight: "0.05" })).toEqual([]);
		expect(plan(0, "0.05", { minTradeWeight: "0.05" })).toEqual(["sell 0.05 reduce"]);
	});

	it("leaves frozen instruments alone and still closes the ones without a target", () => {
		expect(planPair({ frozen: ["BTC"], prices: { BTC: 300, ETH: 100 } })).toEqual(["ETH sell 2"]);
		expect(planPair({ frozen: [], prices: { BTC: 300, ETH: 100 } })).toEqual([
			"BTC sell 0.5",
			"ETH sell 2",
		]);
	});

	it("opens nothing without a price, but still closes in full", () => {
		expect(planPair({ frozen: [], prices: { ETH: 100 }, targets: { BTC: 0.5 } })).toEqual([
			"ETH sell 2",
		]);
		expect(planPair({ frozen: [], prices: { ETH: 100 } })).toEqual(["BTC sell 0.5", "ETH sell 2"]);
	});
});

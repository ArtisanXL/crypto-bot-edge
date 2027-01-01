import { describe, expect, it } from "vite-plus/test";
import type { Instrument, Quote } from "../src/index.ts";
import { Decimal, planTrades } from "../src/index.ts";

const instrument: Instrument = {
	id: "BTC",
	marketType: "perpetual",
	tickSize: new Decimal("0.01"),
	lotSize: new Decimal("0.001"),
	minNotional: new Decimal(5),
};

interface PlanOverrides {
	minTradeWeight?: string;
	driftBand?: string;
	pending?: boolean;
	price?: string;
	slippageRate?: string;
	minQuantity?: string;
}

function withMinQuantity(base: Instrument, minQuantity: string | undefined): Instrument {
	return minQuantity === undefined ? base : { ...base, minQuantity: new Decimal(minQuantity) };
}

function quote(instrumentId: string, price: number | string): Quote {
	return { instrumentId, bid: new Decimal(price), ask: new Decimal(price), timestamp: 0 };
}

function createPlan(target: number, position: string, overrides: PlanOverrides = {}) {
	return planTrades({
		targets: new Map([["BTC", target]]),
		snapshot: {
			equity: new Decimal(1000),
			cash: new Decimal(1000),
			valuations: new Map(),
			positions: new Map(position === "0" ? [] : [["BTC", new Decimal(position)]]),
		},
		instruments: new Map([["BTC", withMinQuantity(instrument, overrides.minQuantity)]]),
		prices: new Map([["BTC", new Decimal(overrides.price ?? 300)]]),
		quotes: new Map([["BTC", quote("BTC", overrides.price ?? 300)]]),
		executable: new Set(["BTC"]),
		feeRate: new Decimal(0),
		slippageRate: new Decimal(overrides.slippageRate ?? 0),
		frozen: new Set(),
		cashBuffer: new Decimal(0),
		minTradeWeight: new Decimal(overrides.minTradeWeight ?? 0),
		driftBand: new Decimal(overrides.driftBand ?? 0),
		pending: new Set(overrides.pending ? ["BTC"] : []),
	});
}

function plan(target: number, position: string, overrides: PlanOverrides = {}) {
	return createPlan(target, position, overrides).trades.map(
		(trade) => `${trade.side} ${trade.quantity}${trade.reduceOnly ? " reduce" : ""}`,
	);
}

function reachesTarget(target: number, position: string) {
	return createPlan(target, position).trades.map((trade) => trade.reachesTarget);
}

/** Plans one instrument at a price of 1, so that quantities are also values. The minimum is 5. */
function planAtPriceOne(target: string, position: string, minQuantity?: string) {
	const result = createPlan(Number(target) / 1000, position, {
		price: "1",
		...(minQuantity !== undefined && { minQuantity }),
	});
	return {
		trades: result.trades.map(
			(trade) => `${trade.side} ${trade.quantity}${trade.reduceOnly ? " reduce" : ""}`,
		),
		dust: [...result.dust],
	};
}

/** Instruments that the minimum of 5 keeps from trading, at a price of 1. */
function belowMinimum(target: number, position: string, overrides: PlanOverrides = {}) {
	return [...createPlan(target / 1000, position, { price: "1", ...overrides }).belowMinimum];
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
			valuations: new Map(),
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
		quotes: new Map(Object.entries(input.prices).map(([id, price]) => [id, quote(id, price)])),
		executable: new Set(Object.keys(input.prices)),
		feeRate: new Decimal(0),
		slippageRate: new Decimal(0),
		frozen: new Set(input.frozen),
		cashBuffer: new Decimal(0),
		minTradeWeight: new Decimal(0),
		driftBand: new Decimal(0),
		pending: new Set(),
	}).trades.map((trade) => `${trade.instrumentId} ${trade.side} ${trade.quantity}`);
}

interface ShortCashInput {
	cash: string;
	/** Target values. Prices are 1, so quantities are also values. The minimum is 5. */
	targets: Record<string, number>;
	positions?: Record<string, number>;
	executable?: Array<string>;
	feeRate?: string;
	slippageRate?: string;
	cashBuffer?: string;
	/** Smallest quantity by instrument id. */
	minQuantities?: Record<string, string>;
}

/** Plans for an account with an equity of 1,000 and little cash. */
function planShortOfCash(input: ShortCashInput) {
	const positions = Object.entries(input.positions ?? {});
	const ids = [...new Set([...Object.keys(input.targets), ...positions.map(([id]) => id)])];
	return planTrades({
		targets: new Map(Object.entries(input.targets).map(([id, value]) => [id, value / 1000])),
		snapshot: {
			equity: new Decimal(1000),
			cash: new Decimal(input.cash),
			valuations: new Map(),
			positions: new Map(positions.map(([id, quantity]) => [id, new Decimal(quantity)])),
		},
		instruments: new Map(
			ids.map((id) => [id, withMinQuantity({ ...instrument, id }, input.minQuantities?.[id])]),
		),
		prices: new Map(ids.map((id) => [id, new Decimal(1)])),
		quotes: new Map(ids.map((id) => [id, quote(id, 1)])),
		executable: new Set(input.executable ?? ids),
		feeRate: new Decimal(input.feeRate ?? 0),
		slippageRate: new Decimal(input.slippageRate ?? 0),
		frozen: new Set(),
		cashBuffer: new Decimal(input.cashBuffer ?? 0),
		minTradeWeight: new Decimal(0),
		driftBand: new Decimal(0),
		pending: new Set(),
	}).trades.map(
		(trade) =>
			`${trade.instrumentId} ${trade.side} ${trade.quantity}${trade.reachesTarget ? "" : " short"}`,
	);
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

	it("trades drift only when it is above the band", () => {
		const band = { driftBand: "0.2" };
		expect(plan(0.3, "1.2", band)).toEqual([]);
		expect(plan(0.3, "0.8", band)).toEqual([]);
		expect(plan(0.3, "1.201", band)).toEqual(["sell 0.201 reduce"]);
		expect(plan(0.3, "0.799", band)).toEqual(["buy 0.201"]);
	});

	it("trades a pending change and a full close inside the band", () => {
		expect(plan(0.3, "1.2", { driftBand: "0.2", pending: true })).toEqual(["sell 0.2 reduce"]);
		expect(plan(0, "0.1", { driftBand: "0.5" })).toEqual(["sell 0.1 reduce"]);
	});

	it("reports an instrument as on target only when the gap is below one lot", () => {
		expect([...createPlan(0.3, "0.9995").onTarget]).toEqual(["BTC"]);
		expect([...createPlan(0.3, "0.999").onTarget]).toEqual([]);
		expect([...createPlan(0.004, "0").onTarget]).toEqual([]);
	});

	it("says which trades reach the target on their own", () => {
		expect(reachesTarget(0.3, "0.5")).toEqual([true]);
		expect(reachesTarget(0, "0.5")).toEqual([true]);
		expect(reachesTarget(-0.3, "0.5")).toEqual([false, false]);
	});

	it("closes a position fully when a reduction would leave less than the minimum", () => {
		expect(planAtPriceOne("3.3", "9.8")).toEqual({ trades: ["sell 9.8 reduce"], dust: [] });
		expect(planAtPriceOne("5", "10")).toEqual({ trades: ["sell 5 reduce"], dust: [] });
		expect(planAtPriceOne("4.999", "10")).toEqual({ trades: ["sell 10 reduce"], dust: [] });
	});

	it("closes such a position also when the reduction is below the smallest trade weight", () => {
		expect(plan(3.3 / 1000, "9.8", { price: "1", minTradeWeight: "0.01" })).toEqual([
			"sell 9.8 reduce",
		]);
	});

	it("does not close a position when the reduction itself is below the minimum", () => {
		expect(planAtPriceOne("3.5", "6")).toEqual({ trades: [], dust: [] });
	});

	it("reports a change that the exchange minimum prevents", () => {
		expect(belowMinimum(4.999, "0")).toEqual(["BTC"]);
		expect(belowMinimum(3.5, "6")).toEqual(["BTC"]);
		expect(belowMinimum(0, "4.999")).toEqual(["BTC"]);
		expect(belowMinimum(0, "10")).toEqual([]);
		expect(belowMinimum(5, "0")).toEqual([]);
		expect(belowMinimum(3.3, "9.8")).toEqual([]);
		expect(belowMinimum(6, "6")).toEqual([]);
		expect(belowMinimum(7, "6", { driftBand: "0.2" })).toEqual([]);
	});

	it("reports a position without a target as dust when it cannot be sold", () => {
		expect(planAtPriceOne("0", "4.999")).toEqual({ trades: [], dust: ["BTC"] });
		expect(planAtPriceOne("0", "0.0005")).toEqual({ trades: [], dust: ["BTC"] });
		expect(planAtPriceOne("0", "5")).toEqual({ trades: ["sell 5 reduce"], dust: [] });
		expect(planAtPriceOne("0", "0")).toEqual({ trades: [], dust: [] });
	});

	it("values a sale after slippage when it checks the minimum", () => {
		const costs = { price: "1", slippageRate: "0.1" };
		expect([...createPlan(0, "5.5", costs).dust]).toEqual(["BTC"]);
		expect(plan(0, "5.5", costs)).toEqual([]);
		expect(plan(0, "5.6", costs)).toEqual(["sell 5.6 reduce"]);
		expect(plan(0.0055, "20", costs)).toEqual(["sell 20 reduce"]);
	});
});

describe("a minimum quantity", () => {
	it("keeps a trade from the plan that is above the minimum value", () => {
		expect(planAtPriceOne("7.999", "0", "8").trades).toEqual([]);
		expect(belowMinimum(7.999, "0", { minQuantity: "8" })).toEqual(["BTC"]);
		expect(planAtPriceOne("8", "0", "8").trades).toEqual(["buy 8"]);
		expect(planAtPriceOne("20", "27.999", "8").trades).toEqual([]);
	});

	it("does not replace the minimum value", () => {
		expect(planAtPriceOne("4.999", "0", "1").trades).toEqual([]);
	});

	it("makes a smaller position without a target dust", () => {
		expect(planAtPriceOne("0", "7.999", "8")).toEqual({ trades: [], dust: ["BTC"] });
		expect(planAtPriceOne("0", "8", "8")).toEqual({ trades: ["sell 8 reduce"], dust: [] });
	});

	it("closes a position fully when a reduction would leave less than it", () => {
		expect(planAtPriceOne("7.999", "20", "8").trades).toEqual(["sell 20 reduce"]);
		expect(planAtPriceOne("8", "20", "8").trades).toEqual(["sell 12 reduce"]);
	});

	it("drops a buy that falls below it when cash is short, and rescales the rest", () => {
		const input = { cash: "50", targets: { A: 60, B: 40 } };
		expect(planShortOfCash({ ...input, minQuantities: { B: "20" } })).toEqual([
			"A buy 30 short",
			"B buy 20 short",
		]);
		expect(planShortOfCash({ ...input, minQuantities: { B: "20.001" } })).toEqual([
			"A buy 50 short",
		]);
	});
});

describe("buys above the available cash", () => {
	it("shrink by one factor and no longer reach their targets", () => {
		expect(planShortOfCash({ cash: "60", targets: { A: 60, B: 40 } })).toEqual([
			"A buy 36 short",
			"B buy 24 short",
		]);
	});

	it("are left alone when the cash is exactly enough", () => {
		expect(planShortOfCash({ cash: "100", targets: { A: 60, B: 40 } })).toEqual([
			"A buy 60",
			"B buy 40",
		]);
	});

	it("drop the smallest first, ties by instrument id, and rescale the rest", () => {
		const plans = [
			{ A: 60, B: 20, C: 20 },
			{ C: 20, B: 20, A: 60 },
		].map((targets) => planShortOfCash({ cash: "24", targets }));
		expect(plans).toEqual([
			["A buy 18 short", "C buy 6 short"],
			["A buy 18 short", "C buy 6 short"],
		]);
	});

	it("reach their targets when dropping the smallest frees enough cash", () => {
		expect(planShortOfCash({ cash: "20", targets: { A: 20, B: 6 } })).toEqual(["A buy 20"]);
	});

	it("disappear when the cash is below the minimum or negative", () => {
		expect(planShortOfCash({ cash: "4.9", targets: { A: 60, B: 40 } })).toEqual([]);
		expect(planShortOfCash({ cash: "-1", targets: { A: 60 } })).toEqual([]);
	});

	it("leave room for their own fees and slippage", () => {
		expect(planShortOfCash({ cash: "110", targets: { A: 200 }, feeRate: "0.1" })).toEqual([
			"A buy 100 short",
		]);
		expect(planShortOfCash({ cash: "110", targets: { A: 200 }, slippageRate: "0.1" })).toEqual([
			"A buy 100 short",
		]);
	});

	it("leave the cash buffer untouched", () => {
		expect(planShortOfCash({ cash: "110", targets: { A: 200 }, cashBuffer: "0.01" })).toEqual([
			"A buy 100 short",
		]);
	});

	it("use the proceeds of executable sells after costs, and of no others", () => {
		const input = { cash: "10", targets: { A: 200 }, positions: { B: 100, C: 50 } };
		expect(planShortOfCash({ ...input, executable: ["A", "B"] })).toEqual([
			"B sell 100",
			"C sell 50",
			"A buy 110 short",
		]);
		const [, , buy] = planShortOfCash({
			...input,
			targets: { A: 90 },
			executable: ["A", "B"],
			feeRate: "0.1",
		});
		expect(buy).toBe("A buy 90");
		const [, , smaller] = planShortOfCash({
			...input,
			targets: { A: 91 },
			executable: ["A", "B"],
			feeRate: "0.1",
		});
		expect(smaller).toBe("A buy 90.909 short");
	});
});

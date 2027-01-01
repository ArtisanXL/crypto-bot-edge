import { describe, expect, it } from "vite-plus/test";
import type { Instrument, OrderSide, Quote, RiskContext } from "../src/index.ts";
import { Decimal, evaluateOrder, hasFreshPrices, markRiskDay } from "../src/index.ts";

const NOW = 1_000_000;

function instrument(id: string, marketType: Instrument["marketType"]): Instrument {
	return {
		id,
		marketType,
		tickSize: new Decimal("0.01"),
		lotSize: new Decimal("0.001"),
		minNotional: new Decimal(1),
	};
}

function quote(instrumentId: string, timestamp = NOW): Quote {
	return { instrumentId, bid: new Decimal(100), ask: new Decimal(100), timestamp };
}

function context(
	positions: Record<string, number>,
	overrides: Partial<RiskContext> = {},
): RiskContext {
	return {
		limits: {
			maxPositionWeight: new Decimal("0.2"),
			maxGrossExposure: new Decimal("0.5"),
			maxDailyLoss: new Decimal("0.03"),
			maxDrawdown: new Decimal("0.2"),
			maxQuoteAgeMs: 30_000,
			maxUnpricedWeight: new Decimal(0),
		},
		snapshot: {
			equity: new Decimal(1000),
			cash: new Decimal(1000),
			valuations: new Map(),
			positions: new Map(
				Object.entries(positions).map(([id, quantity]) => [id, new Decimal(quantity)]),
			),
		},
		instruments: new Map([
			["SPOT", instrument("SPOT", "spot")],
			["PERP", instrument("PERP", "perpetual")],
		]),
		quotes: new Map(["SPOT", "PERP", "A", "B"].map((id) => [id, quote(id)])),
		lastPrices: new Map(),
		now: NOW,
		killSwitchEngaged: false,
		dailyLossLimitHit: false,
		hasUnresolvedOrders: false,
		...overrides,
	};
}

function check(
	side: OrderSide,
	quantity: number,
	riskContext: RiskContext,
	{ instrumentId = "SPOT", reduceOnly = false } = {},
): string {
	const verdict = evaluateOrder(
		{ instrumentId, side, quantity: new Decimal(quantity), reduceOnly },
		riskContext,
	);
	return verdict.approved ? "approved" : verdict.reason;
}

/** SPOT has a bid of 99 and this ask. The maximum spread is 2%. */
function atSpread(ask: string, positions: Record<string, number> = {}): RiskContext {
	const base = context(positions);
	return {
		...base,
		limits: { ...base.limits, maxSpread: new Decimal("0.02") },
		quotes: new Map([["SPOT", { ...quote("SPOT"), bid: new Decimal(99), ask: new Decimal(ask) }]]),
	};
}

const EVERYTHING_BLOCKED = {
	killSwitchEngaged: true,
	dailyLossLimitHit: true,
	hasUnresolvedOrders: true,
	quotes: new Map<string, Quote>(),
};

describe("evaluateOrder", () => {
	it("allows a position up to the limit and refuses more", () => {
		expect(check("buy", 2, context({}))).toBe("approved");
		expect(check("buy", 2.001, context({}))).toBe("max-position-weight");
		expect(check("buy", 1, context({ SPOT: 1.5 }))).toBe("max-position-weight");
	});

	it("limits short positions by absolute size", () => {
		expect(check("sell", 2, context({}), { instrumentId: "PERP" })).toBe("approved");
		expect(check("sell", 2.1, context({}), { instrumentId: "PERP" })).toBe("max-position-weight");
	});

	it("limits the sum of absolute positions", () => {
		expect(check("buy", 1, context({ A: 2, B: -2 }))).toBe("approved");
		expect(check("buy", 1.1, context({ A: 2, B: -2 }))).toBe("max-gross-exposure");
	});

	it("refuses to short spot", () => {
		expect(check("sell", 1, context({}))).toBe("short-spot");
		expect(check("sell", 2, context({ SPOT: 1 }))).toBe("short-spot");
	});

	it.each([
		["kill-switch", { killSwitchEngaged: true }],
		["daily-loss-limit", { dailyLossLimitHit: true }],
		["unresolved-orders", { hasUnresolvedOrders: true }],
		["stale-quote", { quotes: new Map([["SPOT", quote("SPOT", NOW - 30_001)]]) }],
		["stale-quote", { quotes: new Map<string, Quote>() }],
	])("blocks opening orders on %s", (reason, overrides) => {
		expect(check("buy", 1, context({}, overrides))).toBe(reason);
	});

	it("refuses an opening order at a quote above the maximum spread, and allows a reducing one", () => {
		expect(check("buy", 1, atSpread("101"))).toBe("approved");
		expect(check("buy", 1, atSpread("101.01"))).toBe("stale-quote");
		expect(check("sell", 1, atSpread("101.01", { SPOT: 1 }))).toBe("approved");
	});

	it("always allows reducing orders", () => {
		expect(check("sell", 5, context({ SPOT: 5 }, EVERYTHING_BLOCKED))).toBe("approved");
		expect(
			check("buy", 1, context({ PERP: -5 }, EVERYTHING_BLOCKED), { instrumentId: "PERP" }),
		).toBe("approved");
	});

	it("does not trust the reduce-only flag", () => {
		const options = { instrumentId: "PERP", reduceOnly: true };
		expect(check("sell", 1, context({}), options)).toBe("not-reducing");
		expect(check("sell", 2, context({ PERP: 1 }), options)).toBe("not-reducing");
	});

	it("refuses invalid quantities and accounts without equity", () => {
		expect(check("buy", 0, context({}))).toBe("invalid-quantity");
		expect(check("buy", Number.NaN, context({}))).toBe("invalid-quantity");
		const empty = {
			equity: new Decimal(0),
			cash: new Decimal(0),
			positions: new Map(),
			valuations: new Map(),
		};
		expect(check("buy", 1, context({}, { snapshot: empty }))).toBe("no-equity");
	});
});

describe("holdings without a fresh quote", () => {
	const STALE = NOW - 30_001;

	function unpricedContext({
		positions = { A: 2 },
		maxUnpricedWeight = "0.2",
		quotes = [quote("SPOT")],
		lastPrices = { A: 100, B: 100 },
	}: {
		positions?: Record<string, number>;
		maxUnpricedWeight?: string;
		quotes?: Array<Quote>;
		lastPrices?: Record<string, number>;
	} = {}): RiskContext {
		const base = context(positions);
		return {
			...base,
			limits: { ...base.limits, maxUnpricedWeight: new Decimal(maxUnpricedWeight) },
			quotes: new Map(quotes.map((entry) => [entry.instrumentId, entry])),
			lastPrices: new Map(
				Object.entries(lastPrices).map(([id, price]) => [id, new Decimal(price)]),
			),
		};
	}

	it.each([
		["missing", [quote("SPOT")]],
		["stale", [quote("SPOT"), quote("A", STALE)]],
	])("refuse every opening order at a limit of 0 when the quote is %s", (_name, quotes) => {
		const options = { positions: { A: 0.001 }, maxUnpricedWeight: "0", quotes };
		expect(check("buy", 1, unpricedContext(options))).toBe("stale-quote");
	});

	it("allow opening orders at exactly the limit and refuse them just above it", () => {
		expect(check("buy", 1, unpricedContext({ positions: { A: 2 } }))).toBe("approved");
		expect(check("buy", 1, unpricedContext({ positions: { A: 2.001 } }))).toBe("stale-quote");
	});

	it("count together, by absolute size", () => {
		expect(check("buy", 1, unpricedContext({ positions: { A: 1, B: -1 } }))).toBe("approved");
		expect(check("buy", 1, unpricedContext({ positions: { A: 1, B: -1.001 } }))).toBe(
			"stale-quote",
		);
	});

	it.each([
		["missing", []],
		["stale", [quote("SPOT", STALE)]],
	])("never excuse the ordered instrument when its own quote is %s", (_name, quotes) => {
		const options = { maxUnpricedWeight: "1", quotes, lastPrices: { SPOT: 100 } };
		expect(check("buy", 1, unpricedContext({ ...options, positions: {} }))).toBe("stale-quote");
		expect(check("buy", 1, unpricedContext({ ...options, positions: { SPOT: 0.5 } }))).toBe(
			"stale-quote",
		);
	});

	it.each([
		["no", {}],
		["a zero", { A: 0 }],
	])("refuse every opening order with %s stored price", (_name, lastPrices) => {
		const options = { positions: { A: 0.001 }, maxUnpricedWeight: "1", lastPrices };
		expect(check("buy", 1, unpricedContext(options))).toBe("stale-quote");
	});

	it("count toward the maximum gross exposure at their last price", () => {
		const options = {
			positions: { A: 2, PERP: -2 },
			quotes: [quote("SPOT"), quote("PERP")],
			lastPrices: { A: 50 },
		};
		expect(check("buy", 2, unpricedContext(options))).toBe("approved");
		expect(check("buy", 1, unpricedContext({ ...options, lastPrices: { A: 100 } }))).toBe(
			"approved",
		);
		expect(check("buy", 1.001, unpricedContext({ ...options, lastPrices: { A: 100 } }))).toBe(
			"max-gross-exposure",
		);
	});

	it("never block a reducing order", () => {
		const options = { positions: { SPOT: 5, A: 9 }, quotes: [], lastPrices: {} };
		expect(check("sell", 5, unpricedContext(options))).toBe("approved");
	});
});

describe("markRiskDay", () => {
	const limit = new Decimal("0.03");
	const mark = (previous: Parameters<typeof markRiskDay>[0], day: string, equity: number) =>
		markRiskDay(previous, day, new Decimal(equity), limit);

	it("hits the limit at exactly the configured loss and stays hit for the day", () => {
		const start = mark(null, "2026-01-01", 1000);
		expect(mark(start, "2026-01-01", 970.01).lossLimitHit).toBe(false);
		const hit = mark(start, "2026-01-01", 970);
		expect(hit.lossLimitHit).toBe(true);
		expect(mark(hit, "2026-01-01", 1000).lossLimitHit).toBe(true);
	});

	it("starts a new day from the last known equity, so an overnight fall counts", () => {
		const hit = mark(mark(null, "2026-01-01", 1000), "2026-01-01", 900);
		expect(mark(hit, "2026-01-02", 900).lossLimitHit).toBe(false);
		expect(mark(hit, "2026-01-02", 870).lossLimitHit).toBe(true);
	});
});

function judgePrices(
	values: Record<string, number>,
	{ fresh = [], universe = [] }: { fresh?: Array<string>; universe?: Array<string> },
	quoteChanges: Partial<Quote> = {},
): boolean {
	const entries = Object.entries(values);
	return hasFreshPrices({
		limits: { maxQuoteAgeMs: 30_000, maxSpread: new Decimal("0.02") },
		snapshot: {
			equity: new Decimal(1000),
			cash: new Decimal(0),
			positions: new Map(entries.map(([id, value]) => [id, new Decimal(value).div(10)])),
			valuations: new Map(entries.map(([id]) => [id, { price: new Decimal(10), hasQuote: false }])),
		},
		universe,
		quotes: new Map(
			[...Object.keys(values), ...universe].map((id) => [
				id,
				{ ...quote(id, fresh.includes(id) ? NOW - 30_000 : NOW - 30_001), ...quoteChanges },
			]),
		),
		now: NOW,
	});
}

describe("whether a tick had fresh prices", () => {
	it("needs them for 80% of the value of the holdings, whatever the universe has", () => {
		expect(judgePrices({ A: 800, B: 200 }, { fresh: ["A"], universe: ["C", "D", "E"] })).toBe(true);
		expect(judgePrices({ A: 799, B: 201 }, { fresh: ["A"] })).toBe(false);
		expect(judgePrices({ A: 100, B: 900 }, { fresh: ["A"], universe: ["A"] })).toBe(false);
	});

	it("needs them for half of the universe without holdings", () => {
		const universe = ["A", "B", "C", "D"];
		expect(judgePrices({}, { fresh: ["A", "B"], universe })).toBe(true);
		expect(judgePrices({}, { fresh: ["A"], universe })).toBe(false);
		expect(judgePrices({}, { fresh: ["A"], universe: ["A", "B", "C"] })).toBe(false);
	});

	it("needs none while nothing is held and the universe is empty", () => {
		expect(judgePrices({}, {})).toBe(true);
	});

	it("does not count a quote above the maximum spread", () => {
		expect(judgePrices({ A: 100 }, { fresh: ["A"] }, { ask: new Decimal(103) })).toBe(false);
	});
});

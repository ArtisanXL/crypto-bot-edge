import { describe, expect, it } from "vite-plus/test";
import type { Instrument, OrderSide, Quote, RiskContext } from "../src/index.ts";
import { Decimal, evaluateOrder, markRiskDay } from "../src/index.ts";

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
			maxQuoteAgeMs: 30_000,
		},
		snapshot: {
			equity: new Decimal(1000),
			cash: new Decimal(1000),
			positions: new Map(
				Object.entries(positions).map(([id, quantity]) => [id, new Decimal(quantity)]),
			),
		},
		instruments: new Map([
			["SPOT", instrument("SPOT", "spot")],
			["PERP", instrument("PERP", "perpetual")],
		]),
		quotes: new Map(["SPOT", "PERP", "A", "B"].map((id) => [id, quote(id)])),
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
		const empty = { equity: new Decimal(0), cash: new Decimal(0), positions: new Map() };
		expect(check("buy", 1, context({}, { snapshot: empty }))).toBe("no-equity");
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

import type { Instrument, LastPrices, MarketData, OrderSide } from "@crypto-bot-edge/core";
import { Decimal, OrderNotSentError } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import type { PaperExchangeOptions } from "../src/index.ts";
import { MemoryPaperStore, PaperExchange } from "../src/index.ts";

function createExchange(
	marketType: Instrument["marketType"] = "spot",
	options: Pick<PaperExchangeOptions, "quoteFreshness" | "maxSpread"> = {},
	minQuantity?: string,
) {
	const market = { hasQuotes: true, bid: "99", ask: "101", isDown: false, isOpeningAllowed: true };
	const lastPrices: LastPrices = {};
	const marketData: MarketData = {
		getInstruments: async (ids) =>
			ids.map((id) => ({
				id,
				marketType,
				tickSize: new Decimal("0.5"),
				lotSize: new Decimal("0.01"),
				minNotional: new Decimal(10),
				...(minQuantity !== undefined && { minQuantity: new Decimal(minQuantity) }),
			})),
		getCandles: async () => [],
		getQuotes: async (ids) => {
			if (market.isDown) {
				throw new Error("timeout");
			}
			return (market.hasQuotes ? ids : []).map((instrumentId) => ({
				instrumentId,
				bid: new Decimal(market.bid),
				ask: new Decimal(market.ask),
				timestamp: 0,
			}));
		},
	};
	const exchange = new PaperExchange({
		marketData,
		store: new MemoryPaperStore(),
		lastPrices: { getLastPrices: () => lastPrices },
		initialCash: new Decimal(1000),
		feeRate: new Decimal("0.001"),
		slippageRate: new Decimal("0.001"),
		isOpeningAllowed: () => market.isOpeningAllowed,
		...options,
	});
	let sequence = 0;
	const submit = async (
		side: OrderSide,
		quantity: string,
		clientOrderId?: string,
		reduceOnly = false,
	) => {
		sequence += 1;
		return exchange.submitOrder({
			clientOrderId: clientOrderId ?? `order-${sequence}`,
			instrumentId: "X",
			side,
			quantity: new Decimal(quantity),
			reduceOnly,
		});
	};
	return { exchange, submit, market, lastPrices };
}

describe("PaperExchange", () => {
	it("charges spread, slippage and fees on both sides", async () => {
		const { exchange, submit } = createExchange();
		const buy = await submit("buy", "2");
		expect(buy.averagePrice?.toString()).toBe("101.5");
		expect(buy.fee.toString()).toBe("0.203");
		const held = await exchange.getSnapshot();
		expect(held.cash.toString()).toBe("796.797");
		expect(held.equity.toString()).toBe("996.797");

		const sell = await submit("sell", "2");
		expect(sell.averagePrice?.toString()).toBe("98.5");
		const flat = await exchange.getSnapshot();
		expect(flat.cash.toString()).toBe("993.6");
		expect(flat.positions.size).toBe(0);
	});

	it("executes a repeated client order id once", async () => {
		const { exchange, submit } = createExchange();
		const first = await submit("buy", "1", "same");
		expect(await submit("buy", "1", "same")).toEqual(first);
		expect((await exchange.getSnapshot()).positions.get("X")?.toString()).toBe("1");
	});

	it.each([
		["buy", "0.015", "invalid-lot-size"],
		["buy", "0.05", "below-min-notional"],
		["buy", "10", "insufficient-cash"],
		["sell", "1", "insufficient-position"],
	] as const)("rejects %s %s with %s", async (side, quantity, reason) => {
		const { exchange, submit } = createExchange();
		expect(await submit(side, quantity)).toMatchObject({ status: "rejected", reason });
		expect((await exchange.getSnapshot()).cash.toString()).toBe("1000");
	});

	it("rejects an order below the minimum quantity, and fills one at exactly that", async () => {
		const { exchange, submit } = createExchange("spot", {}, "2");
		expect(await submit("buy", "1.99")).toMatchObject({
			status: "rejected",
			reason: "below-min-quantity",
		});
		expect((await exchange.getSnapshot()).cash.toString()).toBe("1000");
		expect(await submit("buy", "2")).toMatchObject({ status: "filled" });
		expect(await submit("sell", "1.99")).toMatchObject({ reason: "below-min-quantity" });
	});

	it("rejects an opening order when opening is stopped while prices load, but still sells", async () => {
		const { exchange, submit, market } = createExchange();
		await submit("buy", "2");
		const opening = submit("buy", "1");
		market.isOpeningAllowed = false;
		expect(await opening).toMatchObject({ status: "rejected", reason: "opening-not-allowed" });
		expect(await submit("sell", "2", "reduce", true)).toMatchObject({ status: "filled" });
		expect((await exchange.getSnapshot()).positions.size).toBe(0);
	});

	it("values a position without a quote at its last price, never at zero", async () => {
		const { exchange, submit, market, lastPrices } = createExchange();
		await submit("buy", "2");
		market.hasQuotes = false;
		await expect(exchange.getSnapshot()).rejects.toThrow("No price for X");
		lastPrices["X"] = { price: "90", timestamp: 0 };
		expect((await exchange.getSnapshot()).equity.toString()).toBe("976.797");
	});

	it("rejects an order without a quote, and still reports an earlier one", async () => {
		const { exchange, submit, market } = createExchange();
		const filled = await submit("buy", "2", "earlier");
		market.hasQuotes = false;
		expect(await submit("buy", "2", "earlier")).toEqual(filled);
		const refused = await submit("sell", "2", "refused");
		expect(refused).toMatchObject({ status: "rejected", reason: "no-market-data" });
		expect(await exchange.getOrder("X", "refused")).toEqual(refused);
	});

	it("returns a known order, and records nothing for a new one, while prices are unavailable", async () => {
		const { exchange, submit, market } = createExchange();
		const filled = await submit("buy", "2", "known");
		market.isDown = true;
		expect(await submit("buy", "2", "known")).toEqual(filled);
		await expect(submit("sell", "2", "new")).rejects.toThrow(OrderNotSentError);
		expect(await exchange.getOrder("X", "new")).toBeNull();
		market.isDown = false;
		expect(await submit("sell", "2", "new")).toMatchObject({ status: "filled" });
	});

	it("executes a client order id once when it is submitted twice at the same time", async () => {
		const { exchange, submit } = createExchange();
		await Promise.all([submit("buy", "1", "same"), submit("buy", "1", "same")]);
		expect((await exchange.getSnapshot()).positions.get("X")?.toString()).toBe("1");
	});

	it("fills at a quote of exactly the largest age, and sends nothing at an older one", async () => {
		const clock = { time: 30_000, now: () => clock.time };
		const { exchange, submit } = createExchange("spot", {
			quoteFreshness: { clock, maxAgeMs: 30_000 },
		});
		expect(await submit("buy", "2")).toMatchObject({ status: "filled" });
		clock.time += 1;
		await expect(submit("sell", "2", "old")).rejects.toThrow(OrderNotSentError);
		expect(await exchange.getOrder("X", "old")).toBeNull();
	});

	it("neither fills nor values at a crossed quote", async () => {
		const { exchange, submit, market, lastPrices } = createExchange();
		await submit("buy", "2");
		lastPrices["X"] = { price: "90", timestamp: 0 };
		market.bid = "102";
		expect(await submit("sell", "2")).toMatchObject({ reason: "no-market-data" });
		expect((await exchange.getSnapshot()).equity.toString()).toBe("976.797");
	});

	it("uses a quote at exactly the maximum spread, and above it only sells", async () => {
		const clock = { now: () => 0 };
		const { exchange, submit, market, lastPrices } = createExchange("spot", {
			maxSpread: new Decimal("0.02"),
			quoteFreshness: { clock, maxAgeMs: 30_000 },
		});
		expect(await submit("buy", "2")).toMatchObject({ status: "filled" });
		lastPrices["X"] = { price: "90", timestamp: 0 };
		expect((await exchange.getSnapshot()).valuations.get("X")).toMatchObject({ hasQuote: true });

		market.ask = "101.01";
		await expect(submit("buy", "1", "wide")).rejects.toThrow(OrderNotSentError);
		expect(await exchange.getOrder("X", "wide")).toBeNull();
		const { valuations } = await exchange.getSnapshot();
		expect(valuations.get("X")).toEqual({ price: new Decimal(90), hasQuote: false });
		const sale = await submit("sell", "2");
		expect(sale).toMatchObject({ status: "filled" });
		expect(sale.averagePrice?.toString()).toBe("98.5");
	});

	it("settles a position once at 0.9 times its last price, also below the minimum", async () => {
		const { exchange, submit, market, lastPrices } = createExchange();
		await submit("buy", "0.1");
		market.hasQuotes = false;
		await expect(exchange.settleDelisted("X", "settlement")).rejects.toThrow("No price for X");
		lastPrices["X"] = { price: "90", timestamp: 0 };
		const { cash } = await exchange.getSnapshot();
		await exchange.settleDelisted("X", "settlement");
		const settled = await exchange.getSnapshot();
		expect(settled.positions.size).toBe(0);
		expect(settled.cash.minus(cash).toString()).toBe("8.0919");
		expect(await exchange.settleDelisted("X", "again")).toBeNull();
		expect((await exchange.getSnapshot()).cash.toString()).toBe(settled.cash.toString());
	});

	it("rejects perpetuals", async () => {
		const { submit } = createExchange("perpetual");
		expect(await submit("buy", "1")).toMatchObject({ reason: "perpetuals-not-supported" });
	});
});

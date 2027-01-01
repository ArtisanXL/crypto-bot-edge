import type {
	AccountSnapshot,
	AccountStore,
	Clock,
	Exchange,
	Instrument,
	LastPrice,
	MarketData,
	MarketOrder,
	OrderReport,
	Quote,
	Valuation,
} from "@crypto-bot-edge/core";
import {
	Decimal,
	expectedFillPrice,
	isFreshQuote,
	isValidQuote,
	isWithinMaxSpread,
	midPrice,
	OrderNotSentError,
} from "@crypto-bot-edge/core";

/** Fraction of the last price that a delisted position is settled at. An assumption. */
export const SETTLEMENT_PRICE_RATE = new Decimal("0.9");

/** Decimal values are stored as strings. */
export interface PaperLedger {
	cash: string;
	/** Base asset quantity by instrument id, without zeros. */
	positions: Record<string, string>;
}

export interface PaperOrder {
	clientOrderId: string;
	instrumentId: string;
	reduceOnly: boolean;
	status: "filled" | "rejected";
	filledQuantity: string;
	averagePrice: string | null;
	fee: string;
	reason: string | null;
}

export interface PaperStore {
	getLedger(): PaperLedger | null;
	getOrder(clientOrderId: string): PaperOrder | null;
	/** Atomically saves the order and the ledger that results from it. */
	commit(order: PaperOrder, ledger: PaperLedger): void;
}

/** Volatile store for backtests and tests. */
export class MemoryPaperStore implements PaperStore {
	#ledger: PaperLedger | null = null;
	readonly #orders = new Map<string, PaperOrder>();

	getLedger(): PaperLedger | null {
		return this.#ledger;
	}

	getOrder(clientOrderId: string): PaperOrder | null {
		return this.#orders.get(clientOrderId) ?? null;
	}

	commit(order: PaperOrder, ledger: PaperLedger): void {
		this.#orders.set(order.clientOrderId, order);
		this.#ledger = ledger;
	}
}

export interface PaperExchangeOptions {
	marketData: MarketData;
	store: PaperStore;
	/** Values positions that have no valid quote within the maximum spread. */
	lastPrices: Pick<AccountStore, "getLastPrices">;
	initialCash: Decimal;
	/** Taker fee as a fraction of filled value. */
	feeRate: Decimal;
	/** Extra price movement against the order, as a fraction, on top of the spread. */
	slippageRate: Decimal;
	/**
	 * Asked right before a fill, after the prices have arrived. While it is false, an order that is
	 * not reduce-only is rejected. Defaults to always true.
	 */
	isOpeningAllowed?: () => boolean;
	/**
	 * Largest age of a quote that an order fills at, in milliseconds. An order without such a quote
	 * was never sent. Leave it out only in backtests: quotes then have no age limit, and an order
	 * without a valid one is rejected for good.
	 */
	quoteFreshness?: { clock: Clock; maxAgeMs: number };
	/**
	 * Largest spread of a quote that fills a buy or values a position, as a fraction of the mid
	 * price. A sale fills at any spread. Left out means no limit.
	 */
	maxSpread?: Decimal | undefined;
}

/** The account as stored, valued at last prices. */
export interface StoredPaperAccount {
	cash: Decimal;
	/** Null when a position has no last price. */
	equity: Decimal | null;
	positions: ReadonlyMap<string, { quantity: Decimal; lastPrice: LastPrice | null }>;
}

function toReport(order: PaperOrder): OrderReport {
	return {
		clientOrderId: order.clientOrderId,
		instrumentId: order.instrumentId,
		reduceOnly: order.reduceOnly,
		status: order.status,
		filledQuantity: new Decimal(order.filledQuantity),
		averagePrice: order.averagePrice === null ? null : new Decimal(order.averagePrice),
		fee: new Decimal(order.fee),
		reason: order.reason,
	};
}

/**
 * Simulated spot exchange. Orders fill completely and at once, at the far side of the
 * spread plus slippage. Perpetuals are rejected until margin and funding are modeled.
 */
export class PaperExchange implements Exchange {
	readonly #options: PaperExchangeOptions;

	constructor(options: PaperExchangeOptions) {
		this.#options = options;
	}

	/** Throws when a position has neither a valid quote within the maximum spread nor a last price. */
	async getSnapshot(): Promise<AccountSnapshot> {
		const { marketData, lastPrices, maxSpread } = this.#options;
		const quotes = await marketData.getQuotes(Object.keys(this.#ledger().positions));
		const quotedPrices = new Map(
			quotes
				.filter((quote) => isValidQuote(quote) && isWithinMaxSpread(quote, maxSpread))
				.map((quote) => [quote.instrumentId, midPrice(quote)]),
		);
		const storedPrices = lastPrices.getLastPrices();
		const { cash, positions } = this.#ledger();
		const quantities = new Map(
			Object.entries(positions).map(([id, quantity]) => [id, new Decimal(quantity)]),
		);
		const valuations = new Map<string, Valuation>();
		let equity = new Decimal(cash);
		for (const [id, quantity] of quantities) {
			const quotedPrice = quotedPrices.get(id);
			const knownPrice = quotedPrice ?? storedPrices[id]?.price;
			if (knownPrice === undefined) {
				throw new Error(`No price for ${id}`);
			}
			const price = new Decimal(knownPrice);
			valuations.set(id, { price, hasQuote: quotedPrice !== undefined });
			equity = equity.plus(quantity.times(price));
		}
		return { equity, cash: new Decimal(cash), positions: quantities, valuations };
	}

	/** Requests no market data, so it also works while that is unavailable. */
	getStoredAccount(): StoredPaperAccount {
		const ledger = this.#ledger();
		const lastPrices = this.#options.lastPrices.getLastPrices();
		const cash = new Decimal(ledger.cash);
		const positions = new Map(
			Object.entries(ledger.positions).map(([id, quantity]) => [
				id,
				{ quantity: new Decimal(quantity), lastPrice: lastPrices[id] ?? null },
			]),
		);
		let equity: Decimal | null = cash;
		for (const { quantity, lastPrice } of positions.values()) {
			equity = lastPrice && equity ? equity.plus(quantity.times(lastPrice.price)) : null;
		}
		return { cash, equity, positions };
	}

	async submitOrder(order: MarketOrder): Promise<OrderReport> {
		const { store, quoteFreshness, maxSpread, isOpeningAllowed = () => true } = this.#options;
		const known = store.getOrder(order.clientOrderId);
		if (known) {
			return toReport(known);
		}
		const { instrument, quote } = await this.#loadMarket(order.instrumentId);
		const submittedMeanwhile = store.getOrder(order.clientOrderId);
		if (submittedMeanwhile) {
			return toReport(submittedMeanwhile);
		}
		if (!order.reduceOnly && !isOpeningAllowed()) {
			return toReport(this.#refuse(order, "opening-not-allowed"));
		}
		const isUsable = (candidate: Quote) =>
			(quoteFreshness
				? isFreshQuote(candidate, quoteFreshness.clock.now(), quoteFreshness.maxAgeMs)
				: isValidQuote(candidate)) &&
			(order.side === "sell" || isWithinMaxSpread(candidate, maxSpread));
		if (instrument && quote && isUsable(quote)) {
			return toReport(this.#fill(order, instrument, quote));
		}
		if (quoteFreshness) {
			throw new OrderNotSentError(`No fresh market data for ${order.instrumentId}`);
		}
		return toReport(this.#refuse(order, "no-market-data"));
	}

	async getOrder(_instrumentId: string, clientOrderId: string): Promise<OrderReport | null> {
		const order = this.#options.store.getOrder(clientOrderId);
		return order ? toReport(order) : null;
	}

	async getOpenOrders(): Promise<Array<OrderReport>> {
		return [];
	}

	async cancelOrder(_instrumentId: string, _clientOrderId: string): Promise<void> {}

	/**
	 * Closes the whole position in a delisted spot instrument at a loss, less the fee, whatever its
	 * size. `settlementId` is stored as the client order id. Returns null without a position, and
	 * throws without a last price.
	 */
	async settleDelisted(instrumentId: string, settlementId: string): Promise<OrderReport | null> {
		const { store, lastPrices, feeRate } = this.#options;
		const ledger = this.#ledger();
		const { [instrumentId]: quantity, ...positions } = ledger.positions;
		if (quantity === undefined) {
			return null;
		}
		const lastPrice = lastPrices.getLastPrices()[instrumentId]?.price;
		if (lastPrice === undefined) {
			throw new Error(`No price for ${instrumentId}`);
		}
		const price = SETTLEMENT_PRICE_RATE.times(lastPrice);
		const value = price.times(quantity);
		const fee = value.times(feeRate);
		const settled: PaperOrder = {
			clientOrderId: settlementId,
			instrumentId,
			reduceOnly: true,
			status: "filled",
			filledQuantity: quantity,
			averagePrice: price.toString(),
			fee: fee.toString(),
			reason: "delisted",
		};
		store.commit(settled, {
			cash: new Decimal(ledger.cash).plus(value).minus(fee).toString(),
			positions,
		});
		return toReport(settled);
	}

	async #loadMarket(
		instrumentId: string,
	): Promise<{ instrument: Instrument | undefined; quote: Quote | undefined }> {
		const { marketData } = this.#options;
		try {
			const [[instrument], [quote]] = await Promise.all([
				marketData.getInstruments([instrumentId]),
				marketData.getQuotes([instrumentId]),
			]);
			return { instrument, quote };
		} catch (error) {
			throw new OrderNotSentError(`No market data for ${instrumentId}: ${String(error)}`, {
				cause: error,
			});
		}
	}

	#ledger(): PaperLedger {
		const { store, initialCash } = this.#options;
		return store.getLedger() ?? { cash: initialCash.toString(), positions: {} };
	}

	#refuse(order: MarketOrder, reason: string): PaperOrder {
		const refused: PaperOrder = {
			clientOrderId: order.clientOrderId,
			instrumentId: order.instrumentId,
			reduceOnly: order.reduceOnly,
			status: "rejected",
			filledQuantity: "0",
			averagePrice: null,
			fee: "0",
			reason,
		};
		this.#options.store.commit(refused, this.#ledger());
		return refused;
	}

	#fill(order: MarketOrder, instrument: Instrument, quote: Quote): PaperOrder {
		const { store, feeRate, slippageRate } = this.#options;
		const ledger = this.#ledger();
		const position = new Decimal(ledger.positions[order.instrumentId] ?? 0);
		const isBuy = order.side === "buy";
		const price = expectedFillPrice(quote, order.side, slippageRate, instrument.tickSize);
		const value = price.times(order.quantity);
		const fee = value.times(feeRate);
		const cash = isBuy
			? new Decimal(ledger.cash).minus(value).minus(fee)
			: new Decimal(ledger.cash).plus(value).minus(fee);
		const nextPosition = isBuy ? position.plus(order.quantity) : position.minus(order.quantity);

		if (instrument.marketType !== "spot") {
			return this.#refuse(order, "perpetuals-not-supported");
		}
		if (order.quantity.lte(0) || !order.quantity.mod(instrument.lotSize).isZero()) {
			return this.#refuse(order, "invalid-lot-size");
		}
		if (order.quantity.lt(instrument.minQuantity ?? 0)) {
			return this.#refuse(order, "below-min-quantity");
		}
		if (value.lt(instrument.minNotional)) {
			return this.#refuse(order, "below-min-notional");
		}
		if (nextPosition.lt(0)) {
			return this.#refuse(order, "insufficient-position");
		}
		if (cash.lt(0)) {
			return this.#refuse(order, "insufficient-cash");
		}

		const { [order.instrumentId]: _replaced, ...otherPositions } = ledger.positions;
		const filled: PaperOrder = {
			clientOrderId: order.clientOrderId,
			instrumentId: order.instrumentId,
			reduceOnly: order.reduceOnly,
			status: "filled",
			filledQuantity: order.quantity.toString(),
			averagePrice: price.toString(),
			fee: fee.toString(),
			reason: null,
		};
		store.commit(filled, {
			cash: cash.toString(),
			positions: nextPosition.isZero()
				? otherPositions
				: { ...otherPositions, [order.instrumentId]: nextPosition.toString() },
		});
		return filled;
	}
}

import type {
	AccountSnapshot,
	Exchange,
	Instrument,
	MarketData,
	MarketOrder,
	OrderReport,
	Quote,
} from "@crypto-bot-edge/core";
import { Decimal, midPrice, roundToWorseTick, ZERO } from "@crypto-bot-edge/core";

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
	initialCash: Decimal;
	/** Taker fee as a fraction of filled value. */
	feeRate: Decimal;
	/** Extra price movement against the order, as a fraction, on top of the spread. */
	slippageRate: Decimal;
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

	async getSnapshot(): Promise<AccountSnapshot> {
		const instrumentIds = Object.keys(this.#ledger().positions);
		const quotes = await this.#options.marketData.getQuotes(instrumentIds);
		const { cash, positions } = this.#ledger();
		const quantities = new Map(
			Object.entries(positions).map(([id, quantity]) => [id, new Decimal(quantity)]),
		);
		const equity = quotes.reduce(
			(sum, quote) => sum.plus(midPrice(quote).times(quantities.get(quote.instrumentId) ?? ZERO)),
			new Decimal(cash),
		);
		return { equity, cash: new Decimal(cash), positions: quantities };
	}

	async submitOrder(order: MarketOrder): Promise<OrderReport> {
		const { marketData, store } = this.#options;
		const [[instrument], [quote]] = await Promise.all([
			marketData.getInstruments([order.instrumentId]),
			marketData.getQuotes([order.instrumentId]),
		]);
		if (!instrument || !quote) {
			throw new Error(`No market data for ${order.instrumentId}`);
		}
		const existing = store.getOrder(order.clientOrderId);
		if (existing) {
			return toReport(existing);
		}
		return toReport(this.#fill(order, instrument, quote));
	}

	async getOrder(_instrumentId: string, clientOrderId: string): Promise<OrderReport | null> {
		const order = this.#options.store.getOrder(clientOrderId);
		return order ? toReport(order) : null;
	}

	async getOpenOrders(): Promise<Array<OrderReport>> {
		return [];
	}

	async cancelOrder(_instrumentId: string, _clientOrderId: string): Promise<void> {}

	#ledger(): PaperLedger {
		const { store, initialCash } = this.#options;
		return store.getLedger() ?? { cash: initialCash.toString(), positions: {} };
	}

	#fill(order: MarketOrder, instrument: Instrument, quote: Quote): PaperOrder {
		const { store, feeRate, slippageRate } = this.#options;
		const ledger = this.#ledger();
		const position = new Decimal(ledger.positions[order.instrumentId] ?? 0);
		const isBuy = order.side === "buy";
		const price = roundToWorseTick(
			isBuy
				? quote.ask.times(slippageRate.plus(1))
				: quote.bid.times(new Decimal(1).minus(slippageRate)),
			instrument.tickSize,
			order.side,
		);
		const value = price.times(order.quantity);
		const fee = value.times(feeRate);
		const cash = isBuy
			? new Decimal(ledger.cash).minus(value).minus(fee)
			: new Decimal(ledger.cash).plus(value).minus(fee);
		const nextPosition = isBuy ? position.plus(order.quantity) : position.minus(order.quantity);

		const refuse = (reason: string): PaperOrder => {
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
			store.commit(refused, ledger);
			return refused;
		};
		if (instrument.marketType !== "spot") {
			return refuse("perpetuals-not-supported");
		}
		if (order.quantity.lte(0) || !order.quantity.mod(instrument.lotSize).isZero()) {
			return refuse("invalid-lot-size");
		}
		if (value.lt(instrument.minNotional)) {
			return refuse("below-min-notional");
		}
		if (nextPosition.lt(0)) {
			return refuse("insufficient-position");
		}
		if (cash.lt(0)) {
			return refuse("insufficient-cash");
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

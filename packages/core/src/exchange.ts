import type { Decimal } from "./decimal.ts";

export type OrderSide = "buy" | "sell";

export interface MarketOrder {
	/** Idempotency key. Submitting the same key twice must never create two orders. */
	clientOrderId: string;
	instrumentId: string;
	side: OrderSide;
	/** Base asset units, always positive. */
	quantity: Decimal;
	/** When true, the exchange must not let the order open or reverse a position. */
	reduceOnly: boolean;
}

export type ExchangeOrderStatus = "open" | "filled" | "canceled" | "rejected";

export interface OrderReport {
	clientOrderId: string;
	instrumentId: string;
	reduceOnly: boolean;
	status: ExchangeOrderStatus;
	filledQuantity: Decimal;
	averagePrice: Decimal | null;
	/** Total fee in the quote asset. */
	fee: Decimal;
	reason: string | null;
}

/** How equity values one position. */
export interface Valuation {
	price: Decimal;
	/** False when the price is only the last known one. */
	hasQuote: boolean;
}

export interface AccountSnapshot {
	/** Total value in the quote asset, including unrealized profit and loss. */
	equity: Decimal;
	cash: Decimal;
	/** Signed base asset quantity by instrument id. Negative is short. Zero positions are omitted. */
	positions: ReadonlyMap<string, Decimal>;
	/** One entry per position. */
	valuations: ReadonlyMap<string, Valuation>;
}

/**
 * The order definitely never reached the exchange, and nothing is stored under its client order id,
 * so submitting it again under the same id is safe.
 */
export class OrderNotSentError extends Error {
	override readonly name = "OrderNotSentError";
}

/** Trading side of one exchange account. The exchange is the source of truth for all of it. */
export interface Exchange {
	getSnapshot(): Promise<AccountSnapshot>;
	/**
	 * A definite refusal is a `rejected` report. Throws `OrderNotSentError` when the order was
	 * never sent, and any other error only when the outcome is unknown.
	 */
	submitOrder(order: MarketOrder): Promise<OrderReport>;
	/** Returns null when the exchange does not know the order. */
	getOrder(instrumentId: string, clientOrderId: string): Promise<OrderReport | null>;
	getOpenOrders(): Promise<Array<OrderReport>>;
	cancelOrder(instrumentId: string, clientOrderId: string): Promise<void>;
}

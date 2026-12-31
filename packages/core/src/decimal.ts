import { Decimal as DecimalJs } from "decimal.js";

/** Decimal type for prices, quantities, fees and balances. Serializes without exponents. */
export const Decimal = DecimalJs.clone({ precision: 40, toExpNeg: -40, toExpPos: 40 });
export type Decimal = DecimalJs;

export const ZERO: Decimal = new Decimal(0);

/** Rounds toward zero to a multiple of `step`. */
export function roundDownToStep(value: Decimal, step: Decimal): Decimal {
	return value.div(step).trunc().times(step);
}

/** Rounds a price to the tick that is worse for the given side: up for buys, down for sells. */
export function roundToWorseTick(price: Decimal, tickSize: Decimal, side: "buy" | "sell"): Decimal {
	const ticks = price.div(tickSize);
	return (side === "buy" ? ticks.ceil() : ticks.floor()).times(tickSize);
}

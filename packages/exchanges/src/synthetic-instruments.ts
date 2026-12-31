import { Decimal } from "@crypto-bot-edge/core";
import type { SyntheticInstrument } from "./synthetic-market-data.ts";

function spot(id: string, basePrice: number, tickSize: string, lotSize: string) {
	return {
		id,
		marketType: "spot",
		basePrice,
		tickSize: new Decimal(tickSize),
		lotSize: new Decimal(lotSize),
		minNotional: new Decimal(1),
	} satisfies SyntheticInstrument;
}

/** Invented trading rules and price levels. Real ones must come from exchange metadata. */
export const SYNTHETIC_INSTRUMENTS: ReadonlyArray<SyntheticInstrument> = [
	spot("BTC-USDT", 50_000, "0.1", "0.00001"),
	spot("ETH-USDT", 2500, "0.01", "0.0001"),
	spot("SOL-USDT", 100, "0.01", "0.001"),
];

import type {
	Candle,
	CandleRequest,
	Clock,
	Instrument,
	MarketData,
	Quote,
} from "@crypto-bot-edge/core";
import { Decimal, intervalMs, roundDownToStep } from "@crypto-bot-edge/core";

export interface SyntheticInstrument extends Instrument {
	/** Price level that the synthetic series moves around, in the quote asset. */
	basePrice: number;
}

export interface SyntheticMarketDataOptions {
	instruments: ReadonlyArray<SyntheticInstrument>;
	seed: number;
	/** Full bid-ask spread as a fraction of the mid price. */
	spreadRate: number;
	clock: Clock;
}

const SAMPLES_PER_CANDLE = 8;
const DAY_MS = 86_400_000;
const WAVES = [
	{ periodMs: 97 * DAY_MS, amplitude: 0.35 },
	{ periodMs: 23 * DAY_MS, amplitude: 0.12 },
	{ periodMs: 3.1 * DAY_MS, amplitude: 0.03 },
	{ periodMs: 0.29 * DAY_MS, amplitude: 0.008 },
];

/** Uniform in [0, 1), derived from a 32-bit FNV-1a hash. */
function hashToUnit(text: string): number {
	let hash = 0x81_1c_9d_c5;
	for (const character of text) {
		hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01_00_01_93);
	}
	return (hash >>> 0) / 2 ** 32;
}

/**
 * Made-up prices as a pure function of instrument, seed and time.
 * Useful for wiring and tests only: results on this data say nothing about real markets.
 */
export class SyntheticMarketData implements MarketData {
	readonly #instruments: ReadonlyMap<string, SyntheticInstrument>;
	readonly #options: SyntheticMarketDataOptions;

	constructor(options: SyntheticMarketDataOptions) {
		this.#options = options;
		this.#instruments = new Map(options.instruments.map((item) => [item.id, item]));
	}

	async getInstruments(instrumentIds: ReadonlyArray<string>): Promise<Array<Instrument>> {
		return instrumentIds.map((id) => this.#instrument(id));
	}

	async getCandles(request: CandleRequest): Promise<Array<Candle>> {
		const instrument = this.#instrument(request.instrumentId);
		const length = intervalMs(request.interval);
		if (request.lastOpenTime + length > this.#options.clock.now()) {
			throw new Error("Requested a candle that is not closed yet");
		}
		return Array.from({ length: request.count }, (_, index) => {
			const openTime = request.lastOpenTime - (request.count - 1 - index) * length;
			const prices = Array.from({ length: SAMPLES_PER_CANDLE + 1 }, (_sample, step) =>
				this.#priceAt(instrument, openTime + (step * length) / SAMPLES_PER_CANDLE),
			);
			return {
				openTime,
				open: prices[0] ?? Number.NaN,
				high: Math.max(...prices),
				low: Math.min(...prices),
				close: prices.at(-1) ?? Number.NaN,
				volume: 1,
			};
		});
	}

	async getQuotes(instrumentIds: ReadonlyArray<string>): Promise<Array<Quote>> {
		const timestamp = this.#options.clock.now();
		return instrumentIds.map((instrumentId) => {
			const instrument = this.#instrument(instrumentId);
			const price = this.#priceAt(instrument, timestamp);
			const halfSpread = this.#options.spreadRate / 2;
			const bid = roundDownToStep(new Decimal(price * (1 - halfSpread)), instrument.tickSize);
			const ask = roundDownToStep(new Decimal(price * (1 + halfSpread)), instrument.tickSize).plus(
				instrument.tickSize,
			);
			return { instrumentId, bid, ask, timestamp };
		});
	}

	#instrument(id: string): SyntheticInstrument {
		const instrument = this.#instruments.get(id);
		if (!instrument) {
			throw new Error(`Unknown instrument ${id}`);
		}
		return instrument;
	}

	#priceAt(instrument: SyntheticInstrument, time: number): number {
		const logReturn = WAVES.reduce((sum, wave, index) => {
			const phase = hashToUnit(`${this.#options.seed}:${instrument.id}:${index}`);
			return sum + wave.amplitude * Math.sin(2 * Math.PI * (time / wave.periodMs + phase));
		}, 0);
		return instrument.basePrice * Math.exp(logReturn);
	}
}

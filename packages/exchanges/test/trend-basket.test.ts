import type { UniverseSource } from "@crypto-bot-edge/core";
import {
	AccountEngine,
	createStrategy,
	DAY_MS,
	Decimal,
	MemoryAccountStore,
	parseTradingAccountConfig,
} from "@crypto-bot-edge/core";
import { describe, expect, it, vi } from "vite-plus/test";
import type { RecordedInstrument } from "../src/index.ts";
import {
	FILL_OFFSET_MS,
	MemoryPaperStore,
	PaperExchange,
	RecordedMarketData,
} from "../src/index.ts";

const FIRST_DAY = Date.UTC(2023, 0, 1);
const DAY_COUNT = 1100;
/** Day index of the first decision of an uninterrupted run. */
const START = 800;
const END = 1000;

/** Made-up daily closes: a slow wave, a faster one and noise from a fixed sequence. */
function makeCloses(seed: number): Array<number> {
	let random = seed;
	let noise = 0;
	return Array.from({ length: DAY_COUNT }, (_, day) => {
		random = (random * 48_271) % 2_147_483_647;
		noise += (random / 2_147_483_647 - 0.5) * 0.06;
		const wave = Math.sin(day / 90 + seed) * 0.5 + Math.sin(day / 17 + seed) * 0.1;
		return 100 * Math.exp(wave + noise);
	});
}

/** `missing` holds day indexes without a candle. */
function makeInstrument(
	id: string,
	seed: number,
	missing: ReadonlyArray<number> = [],
): RecordedInstrument {
	const days = makeCloses(seed)
		.map((close, day) => ({ close, day, openTime: FIRST_DAY + day * DAY_MS }))
		.filter(({ day }) => !missing.includes(day));
	return {
		id,
		marketType: "spot",
		tickSize: new Decimal("0.0001"),
		lotSize: new Decimal("0.0001"),
		minNotional: new Decimal(5),
		candles: days.map(({ close, openTime }) => ({
			openTime,
			open: close,
			high: close,
			low: close,
			close,
			volume: 1,
		})),
		fillVolumes: days.map(({ close, openTime }) => ({
			openTime: openTime + 5 * 60_000,
			baseVolume: "1",
			quoteVolume: String(close),
		})),
	};
}

const SEVEN_DAYS = [700, 701, 702, 703, 704, 705, 706];
const INSTRUMENTS = [
	makeInstrument("A-USDT", 1),
	makeInstrument("B-USDT", 2, SEVEN_DAYS),
	makeInstrument("C-USDT", 3, [900, 901, 902]),
	makeInstrument("D-USDT", 4),
];

const universeSource: UniverseSource = {
	getCandidates: async (monthStart) => ({
		candidates: INSTRUMENTS.map(({ id }) => ({
			instrumentId: id,
			marketType: "spot",
			baseAsset: id.replace("-USDT", ""),
			quoteAsset: "USDT",
			listedAt: FIRST_DAY,
			dailyQuoteVolumes: Array.from({ length: 30 }, (_, index) => ({
				openTime: monthStart - (index + 1) * DAY_MS,
				quoteVolume: 3_000_000,
			})),
		})),
		unavailable: [],
	}),
};

function setUp() {
	const clock = { time: 0, now: () => clock.time };
	const marketData = new RecordedMarketData(INSTRUMENTS, clock);
	const config = parseTradingAccountConfig({
		id: "test",
		mode: "paper",
		strategy: { kind: "trend-basket" },
		risk: { maxUnpricedWeight: "0.2" },
		execution: { minTradeWeight: "0", driftBand: "0.2" },
		paper: { initialCash: "1000", feeRate: "0.001", slippageRate: "0.001" },
	});
	const store = new MemoryAccountStore();
	const exchange = new PaperExchange({
		marketData,
		store: new MemoryPaperStore(),
		lastPrices: store,
		...config.paper,
	});
	const engine = new AccountEngine({
		config,
		strategy: createStrategy(config.strategy),
		marketData,
		exchange,
		store,
		clock,
		universeSource,
	});
	/** Decides at 00:35 UTC on each day index from `first` to `last`, both included. */
	const run = async (first: number, last: number) => {
		for (let day = first; day <= last; day += 1) {
			clock.time = FIRST_DAY + day * DAY_MS + FILL_OFFSET_MS;
			await engine.tick();
		}
	};
	const outcome = () => ({
		state: store.getStrategyState(),
		targets: store.getLatestCycle()?.targets,
	});
	return { store, exchange, run, outcome };
}

async function runUninterrupted(last: number) {
	const account = setUp();
	await account.run(START, last);
	return account;
}

describe("the trend basket on fixture data", () => {
	it("trades towards its targets without borrowing", async () => {
		const { store, exchange } = await runUninterrupted(END);
		const orders = [...store.orders.values()];
		expect(orders.some(({ side, status }) => side === "buy" && status === "filled")).toBe(true);
		expect(orders.some(({ side, status }) => side === "sell" && status === "filled")).toBe(true);
		const weights = [...store.cycles.values()].flatMap(({ targets }) => Object.values(targets));
		expect(Math.max(...weights)).toBeLessThanOrEqual(1 / 12);
		expect(Math.min(...weights)).toBeGreaterThan(0);
		expect((await exchange.getSnapshot()).cash.gt(0)).toBe(true);
		expect(store.events.filter(({ type }) => type === "instrument-frozen")).toHaveLength(3);
	});

	it.each([END, 905, 850])("reaches the same state from a cold start on day %i", async (day) => {
		const expected = (await runUninterrupted(day)).outcome();
		const cold = setUp();
		await cold.run(day, day);
		expect(cold.outcome()).toEqual(expected);
		expect(Object.keys(expected.targets ?? {}).length).toBeGreaterThan(0);
	});

	it("reaches the same state after the stored one is lost", async () => {
		const expected = (await runUninterrupted(END)).outcome();
		const account = await runUninterrupted(END - 1);
		vi.spyOn(account.store, "getStrategyState").mockReturnValueOnce(null);
		await account.run(END, END);
		expect(account.outcome()).toEqual(expected);
	});

	it.each([
		["a week", 850, 857],
		["months", 830, 990],
		["days on which a coin has no candle", 899, 905],
	])("reaches the same state after missing %s", async (_, lastBefore, firstAfter) => {
		const expected = (await runUninterrupted(firstAfter)).outcome();
		const account = await runUninterrupted(lastBefore);
		await account.run(firstAfter, firstAfter);
		expect(account.outcome()).toEqual(expected);
	});
});

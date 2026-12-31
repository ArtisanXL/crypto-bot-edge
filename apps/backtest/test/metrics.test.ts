import { DAY_MS, Decimal } from "@crypto-bot-edge/core";
import { describe, expect, it } from "vite-plus/test";
import type { AccountHistory, DailyRecord, Fill } from "../src/metrics.ts";
import { measure, measureYears } from "../src/metrics.ts";

const START = Date.UTC(2024, 11, 30);

function day(index: number, close: number, changes: Partial<DailyRecord> = {}): DailyRecord {
	return {
		day: START + index * DAY_MS,
		decisionEquity: close,
		lowEquity: close,
		closeEquity: close,
		decisionExposure: 0,
		closeExposure: 0,
		isInvested: false,
		...changes,
	};
}

function fill(index: number, value: number, changes: Partial<Fill> = {}): Fill {
	return {
		time: START + index * DAY_MS + 35 * 60_000,
		instrumentId: "BTC-USDT",
		side: "buy",
		value: new Decimal(value),
		fee: new Decimal(0),
		slippage: new Decimal(0),
		isSettlement: false,
		...changes,
	};
}

function history(days: Array<DailyRecord>, fills: Array<Fill> = []): AccountHistory {
	return { initialEquity: 100, days, fills };
}

const THREE_RETURNS = history([day(0, 101), day(1, 99.99), day(2, 102.9897)]);

describe("the metrics of an equity curve", () => {
	it("annualizes the Sharpe and Sortino ratios of +1%, -1% and +3%", () => {
		const metrics = measure(THREE_RETURNS);
		expect(metrics?.sharpe).toBeCloseTo(9.55, 2);
		expect(metrics?.sortino).toBeCloseTo(33.09, 2);
		expect(metrics?.netReturn).toBeCloseTo(0.029897, 10);
	});

	it("compounds the growth rate over 365 days and divides it by the drawdown", () => {
		const days = Array.from({ length: 730 }, (_, index) => day(index, index === 0 ? 90 : 121));
		const metrics = measure(history(days));
		expect(metrics?.cagr).toBeCloseTo(0.1, 10);
		expect(metrics?.maxDrawdown).toBeCloseTo(0.1, 10);
		expect(metrics?.calmar).toBeCloseTo(1, 10);
	});

	it("measures the drawdown at both daily readings, from a peak that starts at initial cash", () => {
		const intraday = history([day(0, 95), day(1, 110, { decisionEquity: 120 }), day(2, 119)]);
		expect(measure(intraday)?.maxDrawdown).toBeCloseTo(10 / 120, 10);
		expect(measure(history([day(0, 95), day(1, 96)]))?.maxDrawdown).toBeCloseTo(0.05, 10);
	});

	it("measures the pessimistic drawdown from the daily lows, without moving the peak", () => {
		const metrics = measure(history([day(0, 110, { lowEquity: 88 }), day(1, 104.5)]));
		expect(metrics?.maxDrawdown).toBeCloseTo(0.05, 10);
		expect(metrics?.pessimisticDrawdown).toBeCloseTo(0.2, 10);
	});

	it("states turnover and cost drag per year, as fractions of average equity", () => {
		const days = Array.from({ length: 73 }, (_, index) => day(index, 100));
		const metrics = measure(
			history(days, [
				fill(0, 50, { fee: new Decimal("0.05"), slippage: new Decimal("0.15") }),
				fill(9, 30, { side: "sell", fee: new Decimal("0.03") }),
				fill(20, 20, { side: "sell", fee: new Decimal("0.02"), isSettlement: true }),
			]),
		);
		expect(metrics?.turnover).toBeCloseTo(4, 10);
		expect(metrics?.costDrag).toBeCloseTo(0.0125, 10);
		expect(metrics?.tradeCount).toBe(2);
		expect(metrics?.fees).toBe("0.10");
	});

	it("counts the days that end with a position as invested", () => {
		const metrics = measure(
			history([
				day(0, 100, { isInvested: true, closeExposure: 0.4 }),
				day(1, 100),
				day(2, 100),
				day(3, 100),
			]),
		);
		expect(metrics?.timeInvested).toBe(0.25);
		expect(metrics?.averageExposure).toBeCloseTo(0.05, 10);
	});

	it("has no ratio where one is undefined", () => {
		expect(measure(history([day(0, 100), day(1, 100)]))).toMatchObject({
			sharpe: null,
			sortino: null,
			calmar: null,
			cagr: 0,
		});
		expect(measure(history([day(0, 101)]))).toMatchObject({ sharpe: null, sortino: null });
	});
});

describe("the metrics of a part of the period", () => {
	const crash = history(
		[day(0, 200), day(1, 150), day(2, 135), day(3, 165)],
		[fill(1, 10), fill(2, 20)],
	);

	it("rebases equity and the peak to the last close before it", () => {
		const metrics = measure(crash, { from: START + 2 * DAY_MS });
		expect(metrics).toMatchObject({ firstDay: "2025-01-01", lastDay: "2025-01-02", tradeCount: 1 });
		expect(metrics?.netReturn).toBeCloseTo(0.1, 10);
		expect(metrics?.maxDrawdown).toBeCloseTo(0.1, 10);
	});

	it("is null without any day", () => {
		expect(measure(crash, { from: START + 4 * DAY_MS })).toBeNull();
	});

	it("splits the period by UTC year", () => {
		const years = measureYears(crash);
		expect(Object.keys(years)).toEqual(["2024", "2025"]);
		expect(years["2024"]?.netReturn).toBeCloseTo(0.5, 10);
		expect(years["2025"]?.netReturn).toBeCloseTo(0.1, 10);
	});
});

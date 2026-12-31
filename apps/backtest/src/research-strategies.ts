import type { JsonValue, Strategy } from "@crypto-bot-edge/core";
import { annualizedVolatility } from "@crypto-bot-edge/core";
import { z } from "zod";

const delayedStateSchema = z.object({
	inner: z.json(),
	pending: z.record(z.string(), z.number()),
});

/** Stress test: carries out every decision one candle late. The first decision holds only cash. */
export function delayedByOneCandle(strategy: Strategy): Strategy {
	return {
		...strategy,
		id: `${strategy.id}-delayed`,
		decide: ({ candles, state }) => {
			const previous = delayedStateSchema.safeParse(state).data;
			const decision = strategy.decide({ candles, state: previous?.inner ?? null });
			const next: JsonValue = {
				inner: decision.state,
				pending: Object.fromEntries(decision.targets),
			};
			return { targets: new Map(Object.entries(previous?.pending ?? {})), state: next };
		},
	};
}

/** Benchmark: the trend basket's volatility sizing with every coin always held. */
export function createVolatilitySizedStrategy(params: {
	instruments: ReadonlyArray<string>;
	volatilityWindow: number;
	targetVolatility: number;
	maxScale: number;
	resizeThreshold: number;
}): Strategy {
	const { instruments, volatilityWindow, targetVolatility, maxScale, resizeThreshold } = params;
	const scalesSchema = z.record(z.string(), z.number());
	return {
		id: "volatility-sized",
		version: "1",
		interval: "1d",
		universe: instruments,
		lookback: volatilityWindow + 1,
		decide: ({ candles, state }) => {
			const held = scalesSchema.safeParse(state).data ?? {};
			const scales = Object.fromEntries(
				instruments.map((id) => {
					const closes = (candles.get(id) ?? []).map((candle) => candle.close);
					const volatility = annualizedVolatility(closes, volatilityWindow);
					const desired = Math.min(targetVolatility / volatility, maxScale);
					const old = held[id];
					const isClose = old !== undefined && Math.abs(desired / old - 1) <= resizeThreshold;
					return [id, isClose ? old : desired];
				}),
			);
			return {
				targets: new Map(instruments.map((id) => [id, (scales[id] ?? 0) / instruments.length])),
				state: scales,
			};
		},
	};
}

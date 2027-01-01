import type { Clock } from "@crypto-bot-edge/core";
import { untilAborted } from "./abort.ts";

interface Loading<T> {
	answer: Promise<T>;
	controller: AbortController;
	/** Number of callers that still wait for the answer. */
	waiting: number;
}

/**
 * Shares one answer between callers, also while it is loading and for `maxAgeMs` after it arrived.
 * A failure goes to every waiting caller and is not kept. An abort ends the wait of its own caller
 * only; loading stops once no caller waits anymore.
 */
export class SharedAnswer<T> {
	readonly #load: (signal: AbortSignal) => Promise<T>;
	readonly #maxAgeMs: number;
	readonly #clock: Clock;
	#loaded: { answer: T; time: number } | null = null;
	#loading: Loading<T> | null = null;

	constructor(load: (signal: AbortSignal) => Promise<T>, maxAgeMs: number, clock: Clock) {
		this.#load = load;
		this.#maxAgeMs = maxAgeMs;
		this.#clock = clock;
	}

	/** The newest answer and when it arrived, UTC epoch ms, however old it is. */
	get latest(): { answer: T; time: number } | null {
		return this.#loaded;
	}

	async get(signal?: AbortSignal): Promise<T> {
		signal?.throwIfAborted();
		const age = this.#loaded ? this.#clock.now() - this.#loaded.time : Infinity;
		if (this.#loaded && age >= 0 && age < this.#maxAgeMs) {
			return this.#loaded.answer;
		}
		const loading = this.#loading ?? this.#startLoading();
		loading.waiting += 1;
		try {
			return await untilAborted(loading.answer, signal);
		} finally {
			loading.waiting -= 1;
			if (loading.waiting === 0 && this.#loading === loading) {
				this.#loading = null;
				loading.controller.abort();
			}
		}
	}

	#startLoading(): Loading<T> {
		const controller = new AbortController();
		const loading = { answer: this.#loadOnce(controller.signal), controller, waiting: 0 };
		this.#loading = loading;
		return loading;
	}

	async #loadOnce(signal: AbortSignal): Promise<T> {
		try {
			const answer = await this.#load(signal);
			this.#loaded = { answer, time: this.#clock.now() };
			return answer;
		} finally {
			if (!signal.aborted) {
				this.#loading = null;
			}
		}
	}
}

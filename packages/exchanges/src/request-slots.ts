import { untilAborted } from "./abort.ts";

const MAX_RUNNING = 4;
const MAX_STARTS_PER_SECOND = 5;

/** Lets at most 4 tasks run at once, and at most 5 start within any second, in order of arrival. */
export class RequestSlots {
	readonly #waiting: Array<() => void> = [];
	#running = 0;
	#startedLately = 0;

	/** An abort of `signal` ends the wait for a place. The task must handle it once it runs. */
	async run<T>(task: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> {
		await this.#waitForPlace(signal);
		try {
			return await task();
		} finally {
			this.#leave();
		}
	}

	async #waitForPlace(signal: AbortSignal | undefined): Promise<void> {
		signal?.throwIfAborted();
		const { promise, resolve } = Promise.withResolvers<void>();
		this.#waiting.push(resolve);
		this.#startWaiting();
		try {
			await untilAborted(promise, signal);
		} catch (error) {
			const index = this.#waiting.indexOf(resolve);
			if (index === -1) {
				this.#leave();
			} else {
				this.#waiting.splice(index, 1);
			}
			throw error;
		}
	}

	#leave(): void {
		this.#running -= 1;
		this.#startWaiting();
	}

	#startWaiting(): void {
		while (this.#running < MAX_RUNNING && this.#startedLately < MAX_STARTS_PER_SECOND) {
			const start = this.#waiting.shift();
			if (!start) {
				return;
			}
			this.#running += 1;
			this.#startedLately += 1;
			setTimeout(() => {
				this.#startedLately -= 1;
				this.#startWaiting();
			}, 1000);
			start();
		}
	}
}

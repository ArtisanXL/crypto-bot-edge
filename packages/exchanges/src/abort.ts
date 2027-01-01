/** Settles like `promise`, or rejects with the abort reason when `signal` aborts first. */
export async function untilAborted<T>(
	promise: Promise<T>,
	signal: AbortSignal | undefined,
): Promise<T> {
	if (!signal) {
		return promise;
	}
	const aborted = Promise.withResolvers<never>();
	const onAbort = () => {
		aborted.reject(signal.reason);
	};
	if (signal.aborted) {
		onAbort();
	}
	signal.addEventListener("abort", onAbort, { once: true });
	try {
		return await Promise.race([aborted.promise, promise]);
	} finally {
		signal.removeEventListener("abort", onAbort);
	}
}

/** Waits for `ms` milliseconds, or rejects with the abort reason when `signal` aborts first. */
export async function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	const timer = setTimeout(resolve, ms);
	try {
		await untilAborted(promise, signal);
	} finally {
		clearTimeout(timer);
	}
}

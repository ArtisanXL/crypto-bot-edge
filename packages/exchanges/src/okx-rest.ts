import { z } from "zod";
import { sleep } from "./abort.ts";
import { RequestSlots } from "./request-slots.ts";

const BASE_URL = "https://openapi.okx.com/api/v5";
const TIMEOUT_MS = 10_000;
const MAX_TRIES = 6;
/** Longest wait before the second try. It doubles with each further one. */
const FIRST_BACKOFF_MS = 2000;

/** Service unavailable, endpoint timeout, system busy and system error. Can come with HTTP 200. */
const TEMPORARY_CODES = new Set(["50001", "50004", "50013", "50026"]);

/** Rate limit and too frequent operations. Can come with HTTP 200. */
const REFUSAL_CODES = new Set(["50011", "50040"]);

const answerSchema = z.object({
	code: z.string(),
	msg: z.string().default(""),
	data: z.array(z.unknown()).optional(),
});

/** A failure that another try may solve. */
class TemporaryError extends Error {
	override readonly name = "TemporaryError";
}

/** OKX refused the request because of too many requests, possibly by others on the same address. */
class RefusedError extends TemporaryError {}

export interface RequestCounts {
	/** Every try counts. */
	sent: number;
	/** Because of too many requests. */
	refused: number;
	/** For any other reason, a timeout included. A request that the caller ended does not count. */
	failed: number;
}

function parseAnswer(text: string): z.infer<typeof answerSchema> | undefined {
	try {
		return answerSchema.parse(JSON.parse(text));
	} catch {
		return undefined;
	}
}

async function request(path: string, url: string, signal: AbortSignal): Promise<Array<unknown>> {
	let response: Response;
	let text: string;
	try {
		response = await fetch(url, { signal });
		text = await response.text();
	} catch (error) {
		throw new TemporaryError(`No answer from OKX for ${path}: ${String(error)}`, { cause: error });
	}
	const { status, ok } = response;
	const answer = parseAnswer(text);
	if (ok && answer?.code === "0" && answer.data) {
		return answer.data;
	}
	const details = answer ? `code ${answer.code} ${answer.msg}` : "no valid answer";
	const message = `OKX failed for ${path}: HTTP ${status}, ${details}`;
	if (status === 429 || (answer && REFUSAL_CODES.has(answer.code))) {
		throw new RefusedError(message);
	}
	const isTemporary = status >= 500 || (answer && TEMPORARY_CODES.has(answer.code));
	throw isTemporary ? new TemporaryError(message) : new Error(message);
}

/** Reads OKX's public REST API, within limits that leave room for others on the same address. */
export class OkxRest {
	readonly #slots = new RequestSlots();
	#counts: RequestCounts = { sent: 0, refused: 0, failed: 0 };

	/** Returns the counts since the last call, and starts again from 0. */
	takeCounts(): RequestCounts {
		const counts = this.#counts;
		this.#counts = { sent: 0, refused: 0, failed: 0 };
		return counts;
	}

	/**
	 * Returns the `data` of the answer. Tries a temporary failure again, up to 6 tries in total, and
	 * waits for a random part of a growing time in between.
	 */
	async get(
		path: string,
		params: Readonly<Record<string, string>>,
		signal?: AbortSignal,
	): Promise<Array<unknown>> {
		const url = `${BASE_URL}${path}?${new URLSearchParams(params).toString()}`;
		for (let tries = 1; ; tries += 1) {
			try {
				return await this.#slots.run(async () => this.#requestOnce(path, url, signal), signal);
			} catch (error) {
				signal?.throwIfAborted();
				if (!(error instanceof TemporaryError) || tries === MAX_TRIES) {
					throw error;
				}
			}
			await sleep(Math.random() * FIRST_BACKOFF_MS * 2 ** (tries - 1), signal);
		}
	}

	async #requestOnce(
		path: string,
		url: string,
		signal: AbortSignal | undefined,
	): Promise<Array<unknown>> {
		const timeout = new AbortController();
		const timer = setTimeout(() => {
			timeout.abort(new Error(`Timeout after ${TIMEOUT_MS} ms`));
		}, TIMEOUT_MS);
		this.#counts.sent += 1;
		try {
			return await request(
				path,
				url,
				signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
			);
		} catch (error) {
			if (error instanceof RefusedError) {
				this.#counts.refused += 1;
			} else if (!signal?.aborted) {
				this.#counts.failed += 1;
			}
			throw error;
		} finally {
			clearTimeout(timer);
		}
	}
}

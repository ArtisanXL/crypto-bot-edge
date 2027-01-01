import { z } from "zod";
import { sleep } from "./abort.ts";
import { RequestSlots } from "./request-slots.ts";

const BASE_URL = "https://openapi.okx.com/api/v5";
const TIMEOUT_MS = 10_000;
const MAX_TRIES = 6;
/** Longest wait before the second try. It doubles with each further one. */
const FIRST_BACKOFF_MS = 2000;

/**
 * Service unavailable, endpoint timeout, rate limit, system busy, system error and too frequent
 * operations. OKX can send them with HTTP 200.
 */
const TEMPORARY_CODES = new Set(["50001", "50004", "50011", "50013", "50026", "50040"]);

const answerSchema = z.object({
	code: z.string(),
	msg: z.string().default(""),
	data: z.array(z.unknown()).optional(),
});

/** A failure that another try may solve. */
class TemporaryError extends Error {
	override readonly name = "TemporaryError";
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
	const isTemporary =
		status === 429 || status >= 500 || (answer && TEMPORARY_CODES.has(answer.code));
	throw isTemporary ? new TemporaryError(message) : new Error(message);
}

/** Reads OKX's public REST API, within limits that leave room for others on the same address. */
export class OkxRest {
	readonly #slots = new RequestSlots();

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
		try {
			return await request(
				path,
				url,
				signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
			);
		} finally {
			clearTimeout(timer);
		}
	}
}

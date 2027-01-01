import { afterEach, beforeEach, expect, vi } from "vite-plus/test";

export interface OkxRequest {
	path: string;
	params: Record<string, string>;
	/** Time of the request, UTC epoch ms. */
	time: number;
	signal: AbortSignal | null | undefined;
}

/** `index` counts the requests to the same path, from 0. */
type Reply = (request: OkxRequest, index: number) => Response | Promise<Response>;

export const RANDOM = 0.75;

/** An answer in OKX's envelope. */
export function okxAnswer(data: unknown, status = 200): Response {
	return Response.json({ code: "0", msg: "", data }, { status });
}

export function okxError(code: string, status = 200): Response {
	return Response.json({ code, msg: `Message of ${code}`, data: [] }, { status });
}

/** Never answers, but ends when the request is aborted, as `fetch` does. */
export async function noAnswer({ signal }: OkxRequest): Promise<Response> {
	return new Promise((_resolve, reject) => {
		signal?.addEventListener("abort", () => {
			reject(signal.reason);
		});
	});
}

/** Answers after `delayMs`, unless the request is aborted before. */
export async function answerAfter(
	delayMs: number,
	request: OkxRequest,
	answer: () => Response,
): Promise<Response> {
	return Promise.race([
		new Promise<Response>((resolve) => {
			setTimeout(() => {
				resolve(answer());
			}, delayMs);
		}),
		noAnswer(request),
	]);
}

/**
 * Replaces `fetch` in every test of the file, and fails a test that sent a request without a
 * reply in `replies`. Paths are without `/api/v5`. Random numbers are always `RANDOM`.
 */
export function startOkxServer(now: number) {
	const requests: Array<OkxRequest> = [];
	const unexpected: Array<string> = [];
	const replies = new Map<string, Reply>();
	beforeEach(() => {
		requests.length = 0;
		unexpected.length = 0;
		replies.clear();
		vi.useFakeTimers({ now });
		vi.spyOn(Math, "random").mockReturnValue(RANDOM);
		vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
			const url = new URL(input);
			const path = url.pathname.replace("/api/v5", "");
			const reply = replies.get(path);
			if (url.origin !== "https://openapi.okx.com" || !reply) {
				unexpected.push(input);
				throw new Error(`Unexpected request: ${input}`);
			}
			const index = requests.filter((request) => request.path === path).length;
			const request = {
				path,
				params: Object.fromEntries(url.searchParams),
				time: Date.now(),
				signal: init?.signal,
			};
			requests.push(request);
			init?.signal?.throwIfAborted();
			return reply(request, index);
		});
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.useRealTimers();
		expect(unexpected).toEqual([]);
	});
	return { requests, replies };
}

/** Runs every timer until `promise` can settle, and returns it. */
export async function runTimers<T>(promise: Promise<T>): Promise<T> {
	const settled = Promise.allSettled([promise]);
	await vi.runAllTimersAsync();
	await settled;
	return promise;
}

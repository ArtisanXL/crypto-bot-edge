const MIN_TOKEN_LENGTH = 32;

async function sha256(value: string): Promise<ArrayBuffer> {
	return crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
}

/** Refuses every request when the configured token is missing or too short. */
export async function isAuthorized(request: Request, token: string | undefined): Promise<boolean> {
	if (token === undefined || token.length < MIN_TOKEN_LENGTH) {
		return false;
	}
	const [actual, expected] = await Promise.all([
		sha256(request.headers.get("authorization") ?? ""),
		sha256(`Bearer ${token}`),
	]);
	return crypto.subtle.timingSafeEqual(actual, expected);
}

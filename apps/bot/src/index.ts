import { TRADING_ACCOUNTS } from "./accounts.ts";
import { isAuthorized } from "./auth.ts";

export { TradingAccount } from "./trading-account.ts";

const ACCOUNT_ROUTE = new URLPattern({ pathname: "/accounts/:id/:action" });

/**
 * Asia-Pacific is closest to OKX. The hint only counts when the object is first
 * created, so every caller must go through this function.
 */
function getTradingAccount(ctx: ExecutionContext, id: string) {
	return ctx.exports.TradingAccount.getByName(id, { locationHint: "apac" });
}

function errorResponse(status: number, error: string): Response {
	return Response.json({ error }, { status });
}

async function handleAccountRequest(
	request: Request,
	ctx: ExecutionContext,
	accountId: string,
	action: string,
): Promise<Response> {
	const account = getTradingAccount(ctx, accountId);
	switch (`${request.method} ${action}`) {
		case "GET status": {
			break;
		}
		case "POST engage-kill-switch": {
			await account.engageKillSwitch("api");
			break;
		}
		case "POST release-kill-switch": {
			await account.releaseKillSwitch("api");
			break;
		}
		case "POST flatten": {
			await account.flatten("api-flatten");
			break;
		}
		default: {
			return errorResponse(404, "not-found");
		}
	}
	return Response.json(await account.getStatus());
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		if (!(await isAuthorized(request, env.API_TOKEN))) {
			return errorResponse(401, "unauthorized");
		}
		const { pathname } = new URL(request.url);
		if (request.method === "GET" && pathname === "/accounts") {
			return Response.json({ accounts: [...TRADING_ACCOUNTS.keys()] });
		}
		const { id = "", action = "" } = ACCOUNT_ROUTE.exec({ pathname })?.pathname.groups ?? {};
		if (!TRADING_ACCOUNTS.has(id)) {
			return errorResponse(404, "not-found");
		}
		return handleAccountRequest(request, ctx, id, action);
	},

	async scheduled(_controller, _env, ctx): Promise<void> {
		await Promise.all(
			[...TRADING_ACCOUNTS.keys()].map(async (id) => getTradingAccount(ctx, id).ensureRunning()),
		);
	},
} satisfies ExportedHandler<Env>;

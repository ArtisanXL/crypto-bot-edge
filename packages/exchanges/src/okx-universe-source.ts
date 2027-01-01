import type {
	CandidateList,
	UniverseCandidate,
	UniverseRule,
	UniverseSource,
} from "@crypto-bot-edge/core";
import { DAY_MS, findRejection } from "@crypto-bot-edge/core";
import { OKX_EXCLUSIONS } from "./okx-exclusions.ts";
import type { OkxMarketData } from "./okx-market-data.ts";

/**
 * Lists OKX's USDT spot pairs that OKX classifies as crypto. Requests volumes only for those that
 * the rule and the OKX exclusion list do not reject without them.
 */
export class OkxUniverseSource implements UniverseSource {
	readonly #marketData: OkxMarketData;

	constructor(marketData: OkxMarketData) {
		this.#marketData = marketData;
	}

	async getCandidates(monthStart: number, rule: UniverseRule): Promise<CandidateList> {
		const { live, unavailable } = await this.#marketData.getCryptoPairs();
		const controller = new AbortController();
		try {
			const candidates = await Promise.all(
				live.map(async ({ instrumentId, baseAsset, quoteAsset, listTime }) => {
					const sourceExclusion = OKX_EXCLUSIONS.assets.get(baseAsset);
					const candidate: UniverseCandidate = {
						instrumentId,
						marketType: "spot",
						baseAsset,
						quoteAsset,
						listedAt: Math.floor(listTime / DAY_MS) * DAY_MS,
						...(sourceExclusion && { sourceExclusion }),
					};
					return findRejection(candidate, monthStart, rule)
						? candidate
						: this.#withVolumes(candidate, monthStart, rule.volumeDays, controller.signal);
				}),
			);
			return { candidates, unavailable };
		} catch (error) {
			controller.abort(error);
			throw error;
		}
	}

	/**
	 * A day without a candle is left out. Throws without any candle, because OKX answers the same
	 * when it has lost the history of a pair.
	 */
	async #withVolumes(
		candidate: UniverseCandidate,
		monthStart: number,
		days: number,
		signal: AbortSignal,
	): Promise<UniverseCandidate> {
		const { instrumentId } = candidate;
		const candles = await this.#marketData.getCandles(
			{ instrumentId, interval: "1d", lastOpenTime: monthStart - DAY_MS, count: days },
			{ signal },
		);
		if (candles.length === 0) {
			throw new Error(`OKX has no candles for ${instrumentId}`);
		}
		return {
			...candidate,
			dailyQuoteVolumes: candles.map(({ openTime, quoteVolume }) => ({
				openTime,
				quoteVolume: Number(quoteVolume),
			})),
		};
	}
}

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
 * Lists OKX's USDT spot instruments that OKX classifies as crypto. Requests volumes only for those that
 * the rule and the OKX exclusion list do not reject without them.
 */
export class OkxUniverseSource implements UniverseSource {
	readonly #marketData: OkxMarketData;

	constructor(marketData: OkxMarketData) {
		this.#marketData = marketData;
	}

	async getCandidates(monthStart: number, rule: UniverseRule): Promise<CandidateList> {
		const { live, unavailable } = await this.#marketData.getCryptoInstruments();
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
	 * A day without a candle is left out, and older candles then fill the answer. Throws when it has
	 * fewer candles than requested although the listing is old enough, because missing history would
	 * count as days without trades.
	 */
	async #withVolumes(
		candidate: UniverseCandidate,
		monthStart: number,
		days: number,
		signal: AbortSignal,
	): Promise<UniverseCandidate> {
		const { instrumentId, listedAt } = candidate;
		const candles = await this.#marketData.getCandles(
			{ instrumentId, interval: "1d", lastOpenTime: monthStart - DAY_MS, count: days },
			{ signal },
		);
		const expected = Math.min(days, (monthStart - listedAt) / DAY_MS);
		if (candles.length < expected) {
			throw new Error(`OKX has only ${candles.length} daily candles for ${instrumentId}`);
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

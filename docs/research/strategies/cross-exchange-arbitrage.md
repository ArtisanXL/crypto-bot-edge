# Cross-exchange arbitrage

**Aliases:** spatial arbitrage, inter-exchange arbitrage, cross-exchange market making (a variant).

## Summary

Buy a coin on the exchange where it is cheaper and sell it at the same moment where it is dearer. The logic is simple and the gaps were once large. Studies disagree on how far they have closed. What remains is either contested by faster traders or protected by barriers between countries.

## How it works

1. Hold cash and coins on both exchanges in advance. Moving funds after spotting a gap is too slow.
2. Watch the best ask (lowest sell offer) on A and the best bid (highest buy offer) on B.
3. Compute net profit per unit = bid on B - ask on A - fees on both - expected slippage (the price getting worse as the order fills).
4. If it exceeds a safety margin, send both orders together.
5. If only one fills, hedge or close at once.
6. Rebalance balances between the exchanges from time to time.

**Worked example.** Ask 100.00 on A and bid 100.40 on B, with an assumed 0.1% fee on each side. Gross profit is 0.40. Fees are 0.1000 + 0.1004 = 0.2004, leaving 0.1996 per unit. If the price on B slips by 0.20 before the order arrives, the profit is gone.

**Cross-exchange market making** places a resting order on the less liquid exchange and hedges on the more liquid one as soon as it fills. Hummingbot's version hedges immediately, even when the hedge is unprofitable [S1].

## Key parameters

- Minimum net gap, and order size against visible depth.
- Inventory held on each exchange.
- Maximum age of a price quote.

## When it works and when it fails

It works when exchanges are separated by slow transfers, capital controls or one-sided demand. It fails when gaps last less time than the bot needs to react. Gaps that look large and stay open often signal suspended withdrawals or a troubled exchange. That warning is our judgement.

## Costs and risks

Costs include two taker fees (paid for immediate execution), withdrawal fees, and idle capital on every exchange. The main risks are one-sided fills and an exchange freezing funds.

## Evidence

**Strong for the past, mixed for later years.**

- Makarov and Schoar, January 2017 to February 2018, found large recurring gaps, mainly between countries. The Korea-US gap reached 40% for several days, while gaps within one country typically did not exceed 1% on average. They point to capital controls as the main barrier across borders [S2].
- **Negative:** Crépellière, Pelster and Zeisberger, covering 2017-2021, conclude that price differences "hardly exist since April 2018". The strategy's net return was only 25 basis points (0.25%) at the taker fees of a trader with $1 million in monthly volume, ignoring withdrawal fees. It was negative at the highest fees [S3].
- Borri et al. see it differently. Comparing Bitcoin prices in many fiat currencies with Kraken's dollar price, they find gaps after 2020 almost unchanged from the full 2014-2025 period. A long-short strategy on a restricted, more investable set of pairs earned about 4% a week. They attribute the gaps to capital controls, withdrawal limits, transaction costs and settlement delays, and give no estimate of costs in the part we read [S4].

Both can be true: gaps that are easy to trade have closed, while gaps behind barriers remain. That reconciliation is ours.

We found no primary evidence that an ordinary-speed bot with standard fees makes money from this today.

## Fit for this project

- **Data:** live order books from at least two exchanges.
- **Decision frequency:** milliseconds to seconds.
- **Exchange features:** streaming order books, immediate-or-cancel orders, pre-funded accounts.
- **State to persist:** balances per exchange, both legs, unresolved hedges.
- **Workers fit: Poor.** There is no co-location (servers placed next to the exchange). Shared, changing IP addresses are a further problem. Binance applies request limits and bans per IP address, not per API key [S5], so other users of the same address could affect the bot. A monitor that only records gaps would be a cheap way to check the claim.

## Backtesting notes

- Use order books with timestamps from your own receiver. Candle closes from two exchanges are not simultaneous, and they create false gaps.
- Add realistic delay to both legs, and re-check the price on arrival.
- Limit size to the depth shown at the quoted price.
- Include the cost of rebalancing and of capital held on both sides.
- Exclude periods when withdrawals were suspended.

## Sources

- **S1:** [Cross-Exchange Market Making, Hummingbot docs](https://hummingbot.org/strategies/v1-strategies/cross-exchange-market-making/). Accessed 2026-12-31.
- **S2:** [Trading and Arbitrage in Cryptocurrency Markets (Makarov, Schoar)](https://personal.lse.ac.uk/makarov1/index_files/CryptocurrencyMarkets.pdf). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S3:** [Arbitrage in the Market for Cryptocurrencies (Crépellière, Pelster, Zeisberger), TAF Working Paper 67](https://wiwi.uni-paderborn.de/fileadmin-wiwi/cetar/TAF_Working_Paper_Series/TAF_WP_067_CrepellierePelsterZeisberger2022_rev.pdf). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S4:** [Cryptocurrency as an Investable Asset Class: Coming of Age (Borri, Liu, Tsyvinski, Wu), arXiv 2510.14435](https://arxiv.org/html/2510.14435v4). Accessed 2026-12-31.
- **S5:** [Limits, Binance Spot REST API docs](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits). Accessed 2026-12-31.

[S1]: https://hummingbot.org/strategies/v1-strategies/cross-exchange-market-making/
[S2]: https://personal.lse.ac.uk/makarov1/index_files/CryptocurrencyMarkets.pdf
[S3]: https://wiwi.uni-paderborn.de/fileadmin-wiwi/cetar/TAF_Working_Paper_Series/TAF_WP_067_CrepellierePelsterZeisberger2022_rev.pdf
[S4]: https://arxiv.org/html/2510.14435v4
[S5]: https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits

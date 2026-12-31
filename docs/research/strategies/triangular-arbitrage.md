# Triangular arbitrage

**Aliases:** intra-exchange arbitrage, three-leg arbitrage.

## Summary

Trade through three pairs on one exchange, for example USDT to BTC to ETH and back to USDT, when the three prices do not agree. There is no transfer between exchanges. The gaps are tiny and the competition works in milliseconds, so this is the worst fit for the project.

## How it works

1. Pick a loop of three pairs, such as BTC/USDT, ETH/BTC and ETH/USDT.
2. Using the prices you would actually trade at, compute the gross factor G = (1 / ask of BTC/USDT) x (1 / ask of ETH/BTC) x (bid of ETH/USDT).
3. Multiply by (1 - f)^3, where f is the fee per trade.
4. Trade only if the result is greater than 1 plus a safety margin.
5. Send all three orders, one after another or together.
6. If a leg fails, sell whatever coin you are left holding.

Check the reverse direction with its own bids and asks.

**Worked example.** Suppose G = 1.002, a 0.2% gap, and an assumed fee of 0.1% per trade. Then 1.002 x 0.999^3 = 0.99900, a loss of about 0.1%. At this fee the gap must exceed about 0.3% just to break even.

## Key parameters

- Fee tier, which decides almost everything.
- Minimum net gain and order size.
- The set of loops to monitor.
- Sequential or simultaneous orders. Simultaneous orders need balances in all three coins.

## When it works and when it fails

It can work briefly when prices move fast and one pair lags. It fails when a faster bot takes the gap first, or when a leg fills only partly.

## Costs and risks

Three taker fees per loop. Exchange rules on lot size and minimum order value [S1] cause rounding, which leaves small unwanted balances. A failed leg leaves a directional position.

## Evidence

**Negative for ordinary participants.**

- Grimberg, Lauinger and McCoy analysed almost 2 billion Binance trades from November 2017 to August 2019. Triangular sequences were 0.24% of trades. They were profitable 94.97% of the time, with an average net return of 9.3 basis points (0.093%). That figure assumes the lowest fee tier, 2.4 basis points for takers. The trades within a sequence were 20.7 milliseconds apart on average [S2].
- The same authors conclude that triangular arbitrage was rare and small in scale, because of Binance's fees. They found that traders more often used an indirect route to convert between coins they wanted to exchange anyway [S2].
- A 2024 student project ran a live-data system on Binance with 0.1% fees. The average result was -0.29% per loop, and each path took about 3 to 4 seconds [S3].

A quick calculation connects these results. Three fees of 0.1% cost about 30 basis points, more than three times the 9.3 basis points earned by the fastest traders on the lowest fees.

## Fit for this project

- **Data:** live order books for every pair in the loop.
- **Decision frequency:** milliseconds.
- **Exchange features:** streaming books, immediate-or-cancel orders, a very low fee tier.
- **State to persist:** balances, and the status of each leg.
- **Workers fit: Poor.** Without co-location (servers placed next to the exchange), the bot arrives after the competition. More engineering would not fix that.

One idea is still useful. When any other strategy needs to convert one coin into another, compare the direct pair with the route through a third coin.

## Backtesting notes

- Candles are useless here. Only synchronised order book data can show a real gap.
- Add measured network delay to every leg, and assume that others trade first.
- Apply lot-size rounding.
- Use your actual fee tier, not the best published one.
- Count failed and partly filled loops, not only completed ones.

## Sources

- **S1:** [Filters, Binance Spot API docs](https://developers.binance.com/docs/binance-spot-api-docs/filters). Accessed 2026-12-31.
- **S2:** [Empirical Analysis of Indirect Internal Conversions in Cryptocurrency Exchanges (Grimberg, Lauinger, McCoy), arXiv 2002.12274](https://arxiv.org/pdf/2002.12274). Accessed 2026-12-31.
- **S3:** [Triangular Arbitrage on Binance with Real Data Stream (Leung), HKUST independent study, January 2024](https://cse.hkust.edu.hk/~rossiter/independent_studies_projects/binance_arbitrage/binance_arbitrage.pdf). Accessed 2026-12-31. A student project, so weak evidence.

[S1]: https://developers.binance.com/docs/binance-spot-api-docs/filters
[S2]: https://arxiv.org/pdf/2002.12274
[S3]: https://cse.hkust.edu.hk/~rossiter/independent_studies_projects/binance_arbitrage/binance_arbitrage.pdf

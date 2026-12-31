# Crypto trading strategies

Reference notes on common bot strategies: what each one is, how it works, what the evidence says, and how well it suits a bot on Cloudflare Workers. No strategy has been chosen yet. The set covers spot, futures and multi-exchange strategies, because the bot may support all three. Research date: 2026-12-31.

## Comparison

| Strategy | Idea in one line | Market | Suited conditions | Main risk | Evidence | Workers fit |
|---|---|---|---|---|---|---|
| [Trend following](trend-following.md) | Hold what is rising, otherwise hold cash | Spot, futures | Long directional moves | Repeated false signals; deep drawdowns | Moderate | Good |
| [Volatility targeting](volatility-targeting.md) | Shrink positions when markets are wild | Overlay on any | Persistent volatility | Sudden jumps from calm | Moderate (risk), Mixed (return) | Good |
| [Funding and basis carry](funding-carry.md) | Long spot, short futures, collect the premium | Spot + futures | Strong demand for leveraged longs | Liquidation of the short; premium vanishing | Strong (past), Weak (now) | Good |
| [Portfolio rebalancing](portfolio-rebalancing.md) | Trade back to fixed weights | Spot | Assets taking turns leading | Buying a coin that keeps falling | Moderate (risk), Weak (return) | Good |
| [Scheduled DCA](scheduled-dca.md) | Buy a fixed amount on a schedule | Spot | Early fall, later recovery | Full market exposure | Moderate, against it on raw return | Good |
| [Cross-sectional momentum](cross-sectional-momentum.md) | Buy the strongest coins, perhaps short the weakest | Spot, futures | Persistent leaders | Short squeezes; turnover | Mixed | Good |
| [Pairs trading](pairs-trading.md) | Bet that an unusual gap between two coins closes | Futures | Stable relationships | The relationship breaking | Mixed | Fair |
| [Machine learning and sentiment](ml-sentiment-signals.md) | Predict the next return from data or text | Any | Stable patterns | Overfitting | Mixed | Fair |
| [Mean reversion](mean-reversion.md) | Trade against sharp moves | Spot, futures | Calm ranges | Fees larger than the edge; trends | Weak after costs | Fair |
| [Grid trading](grid-trading.md) | Ladder of buys and sells in a range | Spot, futures | Sideways markets | Holding losses after a fall | Weak | Good |
| [Martingale DCA](martingale-dca.md) | Buy more as price falls, sell on the bounce | Spot, futures | Quick recoveries | One very large loss | None found | Good |
| [Market making](market-making.md) | Quote both sides and earn the spread | Spot, futures | Active, directionless markets | Fills just before adverse moves | Weak in practice | Poor |
| [Cross-exchange arbitrage](cross-exchange-arbitrage.md) | Buy on one exchange, sell on another | Spot, futures | Separated markets | One-sided fills; frozen funds | Strong (past), Mixed (later) | Poor |
| [Triangular arbitrage](triangular-arbitrage.md) | Loop through three pairs | Spot | Brief mispricing | Fees; faster rivals | Negative | Poor |
| [Execution algorithms](execution-algorithms.md) | Split large orders | Tooling | Orders large for the book | Price moving away | Tooling, not a profit source | Good |

## How to read the ratings

**Evidence** rates support for making money after realistic costs, unless the cell names something else. It is our judgement of the sources we read.

- **Strong:** several independent studies agree.
- **Moderate:** good support with clear limits, such as one main study or results before costs.
- **Mixed:** credible sources disagree, or results depend heavily on assumptions.
- **Weak:** little support, or an effect smaller than costs.
- **Negative:** the sources mostly show that it does not pay for an ordinary participant.
- **None found:** we found no primary evidence of profitability.

**Workers fit** rates the platform, not the strategy. A Good fit can still be a bad strategy; martingale DCA is the clearest case. The facts used are 128 MB of memory per isolate, state in Durable Objects, shared and changing outgoing IP addresses, and no co-location (servers placed next to the exchange).

- **Good:** decisions minutes or more apart, or orders resting on the exchange.
- **Fair:** workable, with a difficult part such as two-leg execution or offline training.
- **Poor:** depends on reacting faster than others.

Shared addresses matter for every strategy, and exchanges differ. Binance counts request limits per IP address, not per API key ([Binance limits](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits)). OKX limits private REST requests per user ID and only public unauthenticated ones per IP address ([OKX API guide](https://my.okx.com/docs-v5/en/)), which suits shared addresses better. Both were accessed on 2026-12-31.

The strategy files often cite Binance documentation as an example. Check the equivalent rules of the exchange that is finally chosen.

## What to backtest first

This order is our judgement, not a finding from the sources. It favours strategies with some evidence after costs, slow decisions and simple data.

1. **Trend following, long-only, on daily candles for BTC and ETH.** It has the best support of the directional strategies, needs little data and can run on spot without leverage. Expect large drawdowns.
2. **The same strategy with volatility targeting.** It is a small addition, and crypto evidence supports it for steadier risk. Test it as an on/off comparison.
3. **Funding carry, as a measurement first.** Its returns come from a different source than price direction. Since recent research reports negative results in 2025, start by checking whether current funding covers costs, before building the two-leg execution.
4. **Grid trading, as a sceptical test.** It is popular and easy to run, but the evidence is weak. A fair test with unrealised losses included would settle the question for this project.

Every test should be compared with **buy-and-hold** and **scheduled DCA**. A strategy that cannot beat these after costs, in return or in drawdown, is not worth operating.

Leave for later: cross-sectional momentum (needs data on delisted coins) and pairs trading (needs reliable two-leg execution). We would not build martingale DCA, market making or either type of price arbitrage on this platform.

## About the sources

- Only papers, official exchange documentation and official documentation of open-source bots are cited. Two student works are included and labelled where primary evidence was otherwise missing.
- Pages were read through a fetching tool that summarises long documents and sometimes serves a stored copy up to several months old. Where only an abstract or the first part was read, the source entry says so. Check a figure against the original before relying on it.
- Numbers in the worked examples, including fees, are illustrative unless a source is given. Look up current fees before any backtest.
- Past and simulated results describe the period tested. They are not forecasts.
- DCA is split into two files, because the scheduled and safety-order versions behave very differently. Funding carry and dated-futures basis share one file, because the trade is the same.

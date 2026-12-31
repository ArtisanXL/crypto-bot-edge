# Execution algorithms (TWAP and VWAP)

**Aliases:** order slicing, time-weighted average price, volume-weighted average price, participation of volume.

## Summary

These tools split a large order into small pieces so that it moves the market less. They do not decide what to buy or when, and they generate no profit on their own. They matter once order size is large compared with the liquidity on offer; a small bot may never need them.

## How it works

**TWAP (time-weighted).**

1. Take a total quantity Q, a duration D and a number of slices n.
2. Every D / n, send an order for Q / n.
3. Add small random changes to time and size, so that the pattern is harder to spot.
4. If a slice does not fill, carry it forward or send it as a market order.

**VWAP (volume-weighted).** As above, but the size of each slice follows the expected volume in that period: slice = Q x expected volume share. The market VWAP is the sum of (price x volume) divided by the sum of volume.

**Participation (POV or VP).** Trade a set share of actual market volume until finished. The finishing time is unknown.

**Worked example.** Buy 6 BTC over 60 minutes in 12 slices: 0.5 BTC every 5 minutes. If the first two periods are expected to carry 10% and 5% of the hour's volume, a VWAP schedule sends 0.6 and 0.3 BTC instead.

Measure quality with implementation shortfall: the average price paid compared with the mid price (halfway between best bid and ask) when the decision was made.

## Key parameters

- Duration, slice count and randomisation.
- Limit price, beyond which the algorithm pauses.
- Maker orders (resting) or taker orders (immediate) for each slice.
- Rule for unfilled quantity.

## When it works and when it fails

Slicing helps when the order is large compared with the visible order book. It hurts when the price is already moving away, because waiting has a cost. Predictable slices can be spotted and exploited.

## Costs and risks

Fees are the same percentage, but more orders use more of the request limit. A stopped process can leave a half-finished order. The longer the duration, the greater the exposure to price moves.

## Evidence

**Useful as tooling; no evidence of profit, by design.**

- One study trained an agent to sell Bitcoin and compared it with TWAP and an order book version of VWAP. The two baselines performed almost the same: the agent beat them by 7.59 and 7.70 basis points (hundredths of a percent) over one hour. It was trained on January 2020 and tested on February 2020 only, using replayed order books [S1].
- Another used hourly Binance perpetual data, from January 2020 to July 2024 for five coins. A fixed volume curve executed closer to VWAP than a linear model that forecast volume better [S2].

Together these suggest starting with the simplest version.

## Fit for this project

- **Data:** order book depth and, for VWAP, hourly volume history.
- **Decision frequency:** every few seconds to minutes.
- **Exchange features:** Binance runs TWAP on its own side for USDⓈ-M futures, for 5 minutes to 24 hours and above 1,000 USDT, as shown on the access date below [S3].
- **State to persist:** parent order, slices sent, quantity filled, deadline.
- **Workers fit: Good.** Slices minutes apart need no speed. Hummingbot's TWAP executor, with maker and taker modes, is a useful reference [S4].

An exchange-side algorithm keeps running if our process stops. Binance warns that a "success" response does not guarantee execution [S3], so always query the final status.

## Backtesting notes

- Candles cannot show market impact. Use order book data, or assume a cost and test how sensitive results are.
- Do not use the day's real volume to build the VWAP schedule; it was not known in advance.
- Compare against sending the whole order at once.
- For small orders, first check whether the spread and visible depth already cover the size. If so, skip slicing.

## Sources

- **S1:** [RL-Exec: Impact-Aware Reinforcement Learning for Opportunistic Optimal Liquidation (Duflot, Robineau), arXiv 2511.07434](https://arxiv.org/pdf/2511.07434). Accessed 2026-12-31.
- **S2:** [Deep Learning for VWAP Execution in Crypto Markets: Beyond the Volume Curve (Genet), arXiv 2502.13722](https://ar5iv.labs.arxiv.org/html/2502.13722). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S3:** [Algo Trading endpoints (TWAP and VP), Binance API docs](https://developers.binance.com/docs/algo/future-algo/Time-Weighted-Average-Price-New-Order). Accessed 2026-12-31.
- **S4:** [TWAP Executor, Hummingbot docs](https://hummingbot.org/strategies/v2-strategies/executors/twapexecutor/). Accessed 2026-12-31.

[S1]: https://arxiv.org/pdf/2511.07434
[S2]: https://ar5iv.labs.arxiv.org/html/2502.13722
[S3]: https://developers.binance.com/docs/algo/future-algo/Time-Weighted-Average-Price-New-Order
[S4]: https://hummingbot.org/strategies/v2-strategies/executors/twapexecutor/

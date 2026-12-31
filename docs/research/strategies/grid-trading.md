# Grid trading

**Aliases:** spot grid, futures grid, range bot.

## Summary

A grid bot places a ladder of buy orders below the price and sell orders above it, and earns the gap each time the price crosses a level and comes back. It needs no forecast of direction, but it does bet that the price will stay in a range. When the range breaks downward, the bot is left holding coins bought on the way down.

## How it works

1. Choose a lower price L, an upper price U and a number of grids n.
2. Compute the levels. An arithmetic grid uses equal price gaps, (U - L) / n. A geometric grid uses equal ratios, (U / L)^(1/n) [S1].
3. Place buys below the current price and sells above it.
4. When a buy fills, place a sell one level higher. When that sell fills, put the buy back.
5. Outside the range, stop. Binance's spot grid executes no further orders below the lower price [S1], and its futures grid opens no new positions beyond the outer grids [S2].
6. Exit through a stop-loss below L, or accept holding the coins.

**Futures variant.** The same ladder on a perpetual (a futures contract without an expiry date). A neutral grid starts with no position, and the first fill sets its direction; long and short grids start with one [S2]. Leverage adds liquidation, meaning the exchange force-closes the position when its collateral runs out.

**Worked example.** Range 90 to 110 with 5-point gaps, starting at 100, one coin per level, and an assumed fee of 0.1% per fill. Buying at 95 and selling at 100 earns 5 gross. Fees are 0.095 + 0.100 = 0.195, so 4.805 net. If the price instead falls to 80, the coins bought at 95 and 90 are down 15 + 10 = 25. That cancels about five completed round trips (25 / 4.805 = 5.2).

## Key parameters

- Range bounds and grid count. More grids mean more fills, each with a thinner margin.
- Arithmetic or geometric spacing. Geometric keeps the percentage profit per level constant.
- Order size, stop-loss, and leverage for futures.

## When it works and when it fails

It works when the price oscillates inside the range with swings much larger than fees. It fails in a sustained fall, where losses grow while profits are capped. In a sustained rise it sells out early and lags holding.

## Costs and risks

Every level pays fees, so the gap must clearly exceed the round-trip cost. The main risk is many small gains against one large loss. In a futures grid, extreme moves can liquidate the full margin balance [S2].

## Evidence

**Weak.** One paper shows that a grid's expected value is zero, assuming equal chances of up and down moves and no fees [S3]. Our inference is that fees push this below zero, so any profit must come from real mean reversion or from the market rising.

The same paper backtests a grid that re-centres itself after each breakout on Binance minute data for BTC and ETH, January 2021 to July 2024, with a 0.08% fee. It reports an internal rate of return as high as 60-70%, credits much of that to rising prices, and describes no held-out test period [S3]. For ETH the return was not substantially higher than buy-and-hold, though the drawdown (peak-to-trough loss) was smaller, about 50% against 80% [S3]. We found no primary evidence of persistent profitability for the ordinary fixed grid.

## Fit for this project

- **Data:** live price and own fills.
- **Decision frequency:** on each fill, so seconds to hours.
- **Exchange features:** post-only limit orders, open-order queries, client order IDs. Orders must respect tick size, lot size, minimum value and the per-symbol open-order cap [S4].
- **State to persist:** levels, open order IDs, inventory, realised profit.
- **Workers fit: Good.** Resting orders sit on the exchange, so slow reactions cost little. The hard part is catching up after missed events.

## Backtesting notes

- A candle's high and low do not reveal the order in which prices were hit. Use minute data or finer, and allow at most one fill per level per candle.
- A touched price is not a guaranteed fill. Freqtrade, for example, fills at the requested price if it lies within the candle range [S5].
- Count unrealised losses on inventory. Reporting only "grid profit" hides the main risk.
- Choose the range using only data available at the start.
- Compare against buy-and-hold and against holding half cash.

## Sources

- **S1:** [What Is Spot Grid Trading and How Does It Work, Binance Support](https://www.binance.com/en/support/faq/detail/d5f441e8ab544a5b98241e00efb3a4ab?hl=en). Accessed 2026-12-31.
- **S2:** [What Is Futures Grid Trading, Binance Support](https://www.binance.com/en/support/faq/what-is-futures-grid-trading-f4c453bab89648beb722aa26634120c3). Accessed 2026-12-31.
- **S3:** [Dynamic Grid Trading Strategy: From Zero Expectation to Market Outperformance (arXiv 2506.11921)](https://arxiv.org/html/2506.11921v1). Accessed 2026-12-31.
- **S4:** [Filters, Binance Spot API docs](https://developers.binance.com/docs/binance-spot-api-docs/filters). Accessed 2026-12-31.
- **S5:** [Backtesting, Freqtrade docs](https://www.freqtrade.io/en/stable/backtesting/). Accessed 2026-12-31.

[S1]: https://www.binance.com/en/support/faq/detail/d5f441e8ab544a5b98241e00efb3a4ab?hl=en
[S2]: https://www.binance.com/en/support/faq/what-is-futures-grid-trading-f4c453bab89648beb722aa26634120c3
[S3]: https://arxiv.org/html/2506.11921v1
[S4]: https://developers.binance.com/docs/binance-spot-api-docs/filters
[S5]: https://www.freqtrade.io/en/stable/backtesting/

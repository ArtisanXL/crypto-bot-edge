# Martingale DCA

**Aliases:** safety-order bot, DCA bot (as sold by exchanges), averaging down.

## Summary

Open a small position, then buy more at set price drops, usually in growing sizes. This lowers the average entry, so a modest bounce closes the whole position at a profit. It wins often and loses rarely, but the rare loss is large. Despite the shared name, it is very different from [scheduled DCA](scheduled-dca.md).

## How it works

1. Buy a base order at price P0.
2. Place safety orders at growing distances below P0. OKX describes a price step, a price step multiplier and an amount multiplier [S1].
3. After each fill, recompute the average entry: total cost divided by total units.
4. Sell everything when the price reaches the average entry x (1 + take-profit), then start a new cycle.
5. Stop when the maximum number of safety orders is used. From there, either hold or take a stop-loss.

**Worked example.** OKX's own example uses safety orders of 100, 200 and 400 USDT, triggered at drops of 1%, 3% and 7% [S1]. Add a base order of 100 at a price of 100, and ignore fees:

| Fill price | Amount (USDT) | Units |
|---|---|---|
| 100 | 100 | 1.0000 |
| 99 | 100 | 1.0101 |
| 97 | 200 | 2.0619 |
| 93 | 400 | 4.3011 |

The total is 800 USDT for 8.3730 units, an average of 95.54. A 1% take-profit sits at 96.50 and earns 8 USDT. If the price falls to 80 instead, the position is worth 669.84, a loss of 130.16. That is about 16 fully loaded winning cycles. A cycle that closes on the base order alone earns only 1 USDT.

## Key parameters

- Base and safety order size, and amount multiplier.
- Price step and step multiplier.
- Maximum safety orders. This fixes the worst-case capital.
- Take-profit and stop-loss.

## When it works and when it fails

It works in choppy or rising markets where dips recover. It fails in a long decline: the position is largest exactly when the market is weakest.

## Costs and risks

Reserve capital for every safety order in advance. Leverage makes this much more dangerous, since liquidation can arrive before the bounce. The high win rate is misleading, because it says nothing about the size of the losses.

## Evidence

**None found.** No primary evidence of profitability exists among the sources we could find. The material our searches returned was mainly exchange help pages and marketing. OKX itself warns that bot trading could result in a complete loss of the assets [S1].

A related result points the same way. A grid, which also buys on the way down, has zero expected value before fees when up and down moves are equally likely [S2]. Changing order sizes does not create an edge in such a market; it only changes the shape of the outcomes. That last point is our reasoning, not a finding of the paper.

## Fit for this project

- **Data:** live price and own fills.
- **Decision frequency:** on each fill, so minutes to days.
- **Exchange features:** limit and stop orders, open-order queries.
- **State to persist:** cycle number, filled safety orders, average entry, reserved capital.
- **Workers fit: Good** technically. The weakness is the strategy, not the platform.

## Backtesting notes

- Always report maximum drawdown and the worst single cycle beside the win rate.
- Count open positions at the end of the test at market value. Leaving them out hides the losses.
- Include periods of prolonged decline.
- Freqtrade adjusts a trade at most once per candle in backtests, so live results can differ. Its stop-loss is calculated from the first entry price, not the average [S3].
- Do not optimise the number of safety orders on one period. The best setting will simply be the one that just survived it.

## Sources

- **S1:** [What's Spot DCA (Martingale) bot and how to use it, OKX Help Center](https://www.okx.com/en-us/help/whats-spot-dca-martingale-bot-and-how-to-use-it). Accessed 2026-12-31.
- **S2:** [Dynamic Grid Trading Strategy: From Zero Expectation to Market Outperformance (arXiv 2506.11921)](https://arxiv.org/html/2506.11921v1). Accessed 2026-12-31.
- **S3:** [Strategy callbacks, Freqtrade docs](https://www.freqtrade.io/en/stable/strategy-callbacks/). Accessed 2026-12-31.

[S1]: https://www.okx.com/en-us/help/whats-spot-dca-martingale-bot-and-how-to-use-it
[S2]: https://arxiv.org/html/2506.11921v1
[S3]: https://www.freqtrade.io/en/stable/strategy-callbacks/

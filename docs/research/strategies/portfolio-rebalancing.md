# Portfolio rebalancing

**Aliases:** constant-mix portfolio, rebalancing bot, smart portfolio, volatility harvesting.

## Summary

Hold several assets at fixed target weights and trade back to them when they drift. Its proven use is risk control, because it stops one coin from dominating the portfolio. The popular claim that it earns a bonus from volatility is true only when relative prices tend to revert.

## How it works

1. Set target weights that sum to 1, such as 50% BTC and 50% ETH.
2. At each check, compute the current weights: value of each asset divided by total value.
3. Rebalance on a schedule (monthly) or when a weight drifts beyond a band (for example 5 percentage points).
4. Trade the difference: target weight x total value - current value. Sell first, then buy.
5. Skip trades below a minimum size.

**Worked example.** Start with 50 in coin A and 50 in cash. A doubles, so the portfolio is worth 150, and rebalancing gives 75 and 75.

| Next move in A | Rebalanced | Not rebalanced |
|---|---|---|
| Falls by half, back to the start | 37.5 + 75 = 112.5 | 50 + 50 = 100 |
| Doubles again | 150 + 75 = 225 | 200 + 50 = 250 |

Rebalancing won when the price came back, and lost when the trend continued.

## Key parameters

- Target weights and asset list.
- Schedule or drift band, and minimum trade size.
- Whether to hold a cash or stablecoin share.

## When it works and when it fails

It works when assets take turns leading. It fails when one asset keeps winning, because the winner is sold repeatedly, or when one keeps falling towards zero, because the bot keeps buying it. That makes the asset list the most important decision.

## Costs and risks

Costs depend on turnover. Bands usually trade less than daily schedules. The portfolio remains fully exposed to a general market fall, and coins often fall together.

## Evidence

**Moderate for risk control, weak for extra return.**

- Chambers and Zdanowicz show that rebalancing is not itself a source of higher expected value. Any gain comes from mean reversion in prices [S1]. This is a theoretical result, not specific to crypto.
- **Negative:** Petukhina et al. tested 52 coins with 16 traditional assets, 2016-2019. The equal-weight portfolio with coins ended with a loss of about 12-13%, while equal weighting of the traditional assets alone gained about 10%. Trading costs were not modelled directly [S2].
- A study of BTC, ETH, XRP and LTC, August 2015 to July 2023, charged 0.5% per trade and tested on the last 30% of the data. Most portfolios weighted by volatility beat equal weighting, while those that forecast returns did worse [S3].

We found no primary evidence of a reliable rebalancing profit in crypto.

## Fit for this project

- **Data:** daily prices and account balances.
- **Decision frequency:** daily check, with trades weekly or monthly.
- **Exchange features:** spot orders. Minimum order values apply [S4].
- **State to persist:** target weights, last rebalance, progress of the current one.
- **Workers fit: Good.** Slow and light. It also provides the machinery that [cross-sectional momentum](cross-sectional-momentum.md) and [volatility targeting](volatility-targeting.md) need.

## Backtesting notes

- Always compare with the same starting portfolio left untouched.
- Fix the asset list using only what was known at the start. Picking today's survivors guarantees a good result.
- Test several rebalance days. A monthly result can depend on the date chosen.
- Compare bands and schedules at equal turnover.
- Report total final value beside volatility and drawdown, since the benefit is mostly in the last two.

## Sources

- **S1:** [The Limitations of Diversification Return (Chambers, Zdanowicz), 2014](https://www.hec.ca/finance/Fichier/Chambers2014.pdf). Accessed 2026-12-31.
- **S2:** [Investing with Cryptocurrencies: evaluating their potential for portfolio allocation strategies (Petukhina, Trimborn, Härdle, Elendner), arXiv 2009.04461](https://arxiv.org/pdf/2009.04461). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S3:** [Optimal vs. Naive Diversification in the Cryptocurrencies Market: The Role of Time-Varying Moments and Transaction Costs, arXiv 2501.12841](https://arxiv.org/pdf/2501.12841v3). Accessed 2026-12-31.
- **S4:** [Filters, Binance Spot API docs](https://developers.binance.com/docs/binance-spot-api-docs/filters). Accessed 2026-12-31.

[S1]: https://www.hec.ca/finance/Fichier/Chambers2014.pdf
[S2]: https://arxiv.org/pdf/2009.04461
[S3]: https://arxiv.org/pdf/2501.12841v3
[S4]: https://developers.binance.com/docs/binance-spot-api-docs/filters

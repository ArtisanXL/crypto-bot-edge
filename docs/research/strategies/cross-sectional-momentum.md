# Cross-sectional momentum

**Aliases:** relative strength, coin rotation, long-short momentum.

## Summary

Rank many coins by recent return, buy the strongest and optionally short the weakest. Unlike [trend following](trend-following.md), it asks which coins are beating the others, not whether prices are rising. Published results look good, but they weaken when costs, short selling and data errors are treated realistically.

## How it works

1. Define the universe, for example the 30 most traded coins, using only information available on that date.
2. Compute each coin's return over the last J days.
3. Rank the coins. Buy the top group; in the long-short version, also short the bottom group.
4. Weight positions equally or by market value, with a cap per coin.
5. Hold for K days, then rank again.

**Worked example.** With ten coins and 1,000 USDT, long-only, take the top fifth: two coins at 500 each. A week later one stays in the top two and one drops out. Sell the one that left and buy its replacement. That turns over about 500 out and 500 in, so an assumed 0.1% fee costs about 1 USDT, or 0.1% of capital each week and roughly 5% a year.

## Key parameters

- Look-back J, holding period K and group size.
- Universe filters for trading volume, market value and age of listing.
- Long-only or long-short.

## When it works and when it fails

It works when differences between coins persist for days or weeks. It fails when leadership rotates quickly, or when the weakest coins jump sharply and hurt the short side. The long-only form still falls with the whole market.

## Costs and risks

Turnover is high, and smaller coins have wider spreads. Shorts can lose more than the original position, and need futures or borrowing. Coins can also be delisted while held.

## Evidence

**Mixed.**

- Liu, Tsyvinski and Wu, for 2014-2018, found that buying the top fifth and shorting the bottom fifth earned 2.7% to 4.1% a week for one- to three-week look-backs. They note that this ignores trading costs and whether shorting is feasible [S1].
- An update by overlapping authors, with coin data from the end of 2013 to September 2025, still finds a long-short spread of 2.6% a week for two-week momentum, and 2.1% after 2020 [S2]. The part we read does not state how costs are treated.
- **Negative:** Han, Kang and Ryu, with costs of 15 basis points (0.15%) per trade, call the evidence weak. Of 21 selected portfolios, tested from 2017 to August 2023, five were liquidated, and their introduction says only six beat the market. A later section says eight did so on Sharpe ratio [S3].
- **Contested:** the CTREND factor, which uses machine learning on price and volume signals, was published as surviving transaction costs, for 2015-2022 [S4]. A 2026 re-examination corrected timing and data errors. The mean weekly return fell to 0.05% and the Sharpe ratio to 0.01 [S5].

## Fit for this project

- **Data:** daily candles for the whole universe, plus past listings and delistings.
- **Decision frequency:** weekly, or every few days.
- **Exchange features:** spot for long-only; perpetual futures for shorts.
- **State to persist:** universe snapshot, target weights, progress of an unfinished rebalance.
- **Workers fit: Good.** The calculation is small. A rebalance involves many orders, so it must be able to resume, and Binance counts API request limits per IP address, not per key [S6], which matters with shared addresses.

## Backtesting notes

- Survivorship bias is the biggest trap. Include coins that later died.
- Check extreme returns by hand. Token redenominations create false gains, one of the errors found in the CTREND work [S5].
- Model costs per coin, not one flat rate.
- Simulate margin and liquidation on the short side.
- Test long-only separately, since that is what a spot bot can actually do.

## Sources

- **S1:** [Common Risk Factors in Cryptocurrency (Liu, Tsyvinski, Wu), NBER Working Paper 25882](https://www.nber.org/papers/w25882.pdf). Accessed 2026-12-31.
- **S2:** [Cryptocurrency as an Investable Asset Class: Coming of Age (Borri, Liu, Tsyvinski, Wu), arXiv 2510.14435](https://arxiv.org/html/2510.14435v4). Accessed 2026-12-31.
- **S3:** [Time-Series and Cross-Sectional Momentum in the Cryptocurrency Market: A Comprehensive Analysis under Realistic Assumptions (Han, Kang, Ryu)](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S4:** [A Trend Factor for the Cross Section of Cryptocurrency Returns (Fieberg et al.), Journal of Financial and Quantitative Analysis, 2025](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S5:** [The Cryptocurrency Trend Factor Revisited (Pang, Wang), arXiv 2611.01951, October 2026](https://arxiv.org/pdf/2611.01951). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S6:** [Limits, Binance Spot REST API docs](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits). Accessed 2026-12-31.

[S1]: https://www.nber.org/papers/w25882.pdf
[S2]: https://arxiv.org/html/2510.14435v4
[S3]: https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf
[S4]: https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747
[S5]: https://arxiv.org/pdf/2611.01951
[S6]: https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits

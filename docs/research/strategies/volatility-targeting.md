# Volatility targeting

**Aliases:** volatility scaling, volatility-managed portfolio, risk-based position sizing.

## Summary

Adjust position size so that expected risk stays roughly constant: smaller when the market is wild, larger when it is calm. It is an overlay on another strategy, not a strategy of its own. The evidence supports it for controlling risk, and is divided on whether it improves returns.

## How it works

1. Choose a target annual volatility, for example 20%.
2. Estimate current volatility from recent daily returns: v = standard deviation x square root of 365. Crypto trades every day, so use 365, not the 252 trading days used for shares.
3. Compute the exposure: w = target / v.
4. Cap w, for example at 1 to avoid borrowing.
5. Multiply the underlying strategy's position by w.
6. Trade only when w has changed by more than a set band.

**Worked example.** Daily standard deviation is 2.5%, so v = 2.5% x 19.10 = 47.8%. With a 20% target, w = 20 / 47.8 = 0.42, so hold 42% of the normal position and keep the rest in cash. If volatility rises to 80%, w drops to 0.25.

## Key parameters

- Target volatility.
- Estimation window or decay. A short window reacts faster and trades more.
- Exposure cap and no-trade band.

## When it works and when it fails

It works when volatility is persistent, so that recent readings predict the near future. It fails on sudden jumps from calm conditions, when the position is at its largest. After a crash it can keep exposure low during a fast recovery.

## Costs and risks

It adds turnover, which a no-trade band reduces. Without a cap, calm markets lead to high leverage just before trouble. It does not limit the loss on any single day.

## Evidence

**Moderate for risk control, mixed for return.**

- Harvey et al. (2018) studied more than 60 assets, with data from as early as 1926. Extreme returns became less likely across assets. Sharpe ratios (return per unit of volatility) improved for shares and credit, for example from 0.40 to about 0.48-0.51 for US equities in 1927-2017. The effect was negligible for bonds, currencies and commodities [S1].
- For crypto, Harvey et al. (2022) call the method effective at controlling risk. Bitcoin's Sharpe ratio was typically modestly higher and Ether's little changed, using data from each coin's Coinbase listing to June 2022 [S2].
- Moreira and Muir found large gains from reducing risk when volatility is high, across several equity factors and the currency carry trade [S3].
- **Negative:** Cederburg et al. tested 103 equity strategies. Volatility-managed versions did not systematically win, and reasonable versions that could be run in real time did worse than the originals [S4].

For this project, the crypto-specific result is the most relevant one: expect steadier risk, not more profit.

## Fit for this project

- **Data:** daily or hourly returns.
- **Decision frequency:** daily.
- **Exchange features:** whatever the underlying strategy uses.
- **State to persist:** the volatility estimate and the current exposure.
- **Workers fit: Good.** It is a few lines of arithmetic, and any directional strategy in this folder can use it.

## Backtesting notes

- Use only past returns to size today's position. Harvey et al. leave a gap of one day between estimate and trade [S1].
- Compare at equal average volatility. A lower drawdown may only reflect a smaller position.
- Test it on top of a real strategy, such as [trend following](trend-following.md), as well as on buy-and-hold.
- Charge for the extra turnover.
- Fix the target in advance. It is a risk choice, not a parameter to optimise.

## Sources

- **S1:** [The Impact of Volatility Targeting (Harvey et al.), Journal of Portfolio Management, 2018](https://people.duke.edu/~charvey/Research/Published_Papers/P135_The_impact_of.pdf). Accessed 2026-12-31.
- **S2:** [An Investor's Guide to Crypto (Harvey et al.), Journal of Portfolio Management, November 2022](https://people.duke.edu/~charvey/Research/Published_Papers/P164_An_investors_guide.pdf). Accessed 2026-12-31.
- **S3:** [Volatility Managed Portfolios (Moreira, Muir), NBER Working Paper 22208](https://www.nber.org/papers/w22208). Accessed 2026-12-31. Abstract only.
- **S4:** [On the performance of volatility-managed portfolios (Cederburg, O'Doherty, Wang, Yan), Journal of Financial Economics, 2020](https://ideas.repec.org/a/eee/jfinec/v138y2020i1p95-117.html). Accessed 2026-12-31. Abstract only.

[S1]: https://people.duke.edu/~charvey/Research/Published_Papers/P135_The_impact_of.pdf
[S2]: https://people.duke.edu/~charvey/Research/Published_Papers/P164_An_investors_guide.pdf
[S3]: https://www.nber.org/papers/w22208
[S4]: https://ideas.repec.org/a/eee/jfinec/v138y2020i1p95-117.html

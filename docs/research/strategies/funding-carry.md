# Funding and basis carry

**Aliases:** cash and carry, funding-rate arbitrage, delta-neutral yield, basis trade.

## Summary

Buy a coin on the spot market and short the same amount in futures. Price moves cancel, and the trade earns either the funding payments on a perpetual or the premium on a dated future. The effect is well documented, but recent research finds that it shrank after 2024 and turned negative in 2025.

## How it works

**Perpetual version.** A perpetual future never expires. Instead, traders pay each other funding to keep its price near spot. When the rate is positive, longs pay shorts [S1].

1. Estimate the average funding rate over the coming holding period.
2. If it covers all costs with a margin, buy N units on spot and short N units of the perpetual.
3. Collect funding = position value x funding rate at each interval.
4. Move collateral if a price rise drains the futures margin.
5. Close both legs when expected funding falls below a threshold.

The default interval on Binance is 8 hours [S1]; Hyperliquid pays hourly [S2].

**Dated version.** A future priced at F above spot S with T days left locks in roughly (F - S) / S x 365 / T a year, before costs. On Binance, quarterly contracts settle to the average index price over the last 30 minutes [S3], so the gap closes at expiry.

**Worked example.** Position value is 10,000 and funding is 0.01% per 8 hours. Income is 1 per interval, 3 a day and 1,095 a year. With 10,000 in spot and 5,000 as futures margin, that is 7.3% on 15,000 of capital. If opening and closing both legs costs an assumed 30 in total, the first 10 days only cover costs. For a dated future at 102 against spot at 100 with 90 days left, the annualised gap is 2% x 365 / 90 = 8.11%.

## Key parameters

- Entry and exit funding thresholds, and minimum holding time.
- Margin buffer and leverage on the short.
- Limits per exchange and per coin.

## When it works and when it fails

It works when many traders want leveraged long exposure, typically in rising markets. It fails when funding turns negative, when the gap is smaller than costs, or when a sharp rally liquidates the short before collateral arrives.

## Costs and risks

- **Liquidation.** In the BIS study, the futures leg at 10x leverage would have been liquidated in more than half of the months [S4].
- **Auto-deleveraging.** If the insurance fund cannot absorb a bankrupt position, Binance closes profitable opposing positions, ranked by profit and leverage [S5]. That can remove the hedge in a crash.
- **Exchange failure.** Coins and collateral sit on an exchange. The results of He et al. below assume that it stays solvent [S6].

## Evidence

**Strong that it existed; weak that it still pays.**

- The BIS study, March 2019 to January 2022, found average annual carry on one-month Bitcoin futures of 11.10% on OKEx and 8.69% on CME. The CME trade had a Sharpe ratio (return per unit of volatility) of only 0.59 before transaction costs [S4].
- He et al., January 2020 to March 2024, report a Bitcoin Sharpe ratio of 3.35 under their highest fee tier. That tier still assumes maker fees and at least $1 million of spot and $15 million of futures volume in 30 days. They also found the price gap shrinking by about 22 percentage points a year [S6].
- **Negative:** Borri et al. report a Sharpe ratio of 6.45 for August 2020 to May 2025, but 4.06 from 2024, and negative in 2025. The part we read does not say how costs are treated [S7].
- **Negative:** across 26 exchanges over eight days in November 2025, only 8 of 20 simulated trades on the best cross-exchange funding gaps were profitable after costs [S8].

## Fit for this project

- **Data:** funding history and forecast, spot and futures prices, margin level.
- **Decision frequency:** hourly, with more frequent margin checks.
- **Exchange features:** spot and futures on one venue, ideally with shared collateral.
- **State to persist:** both legs, funding received, margin ratio, repair status.
- **Workers fit: Good.** Slow decisions suit it, but margin monitoring must be reliable.

## Backtesting notes

- Use actual funding payments, not the current rate multiplied by a year.
- Charge four fills, and show results on total capital, not position value.
- Simulate margin on minute highs, because daily closes hide liquidations.
- Report 2024 onwards separately.

## Sources

- **S1:** [Introduction to Binance Futures Funding Rates, Binance Support](https://www.binance.com/en/support/faq/introduction-to-binance-futures-funding-rates-360033525031). Accessed 2026-12-31.
- **S2:** [Funding, Hyperliquid docs](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding). Accessed 2026-12-31.
- **S3:** [Delivery and Settlement of Quarterly Futures, Binance Support](https://www.binance.com/en/support/faq/delivery-and-settlement-of-quarterly-futures-a3401595e1734084959c61491bc0dbe3). Accessed 2026-12-31.
- **S4:** [Crypto carry (Schmeling, Schrimpf, Todorov), BIS Working Paper 1087, April 2023](https://www.bis.org/publications/working-paper-1087-crypto-carry.pdf). Accessed 2026-12-31.
- **S5:** [What Is Auto-Deleveraging (ADL) and How Does It Work, Binance Support](https://www.binance.com/en/support/faq/what-is-auto-deleveraging-adl-and-how-does-it-work-360033525471). Accessed 2026-12-31.
- **S6:** [Fundamentals of Perpetual Futures (He, Manela, Ross, von Wachter), arXiv 2212.06888](https://arxiv.org/pdf/2212.06888). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S7:** [Cryptocurrency as an Investable Asset Class: Coming of Age (Borri, Liu, Tsyvinski, Wu), arXiv 2510.14435](https://arxiv.org/html/2510.14435v4). Accessed 2026-12-31.
- **S8:** [The Two-Tiered Structure of Cryptocurrency Funding Rate Markets (Zhivkov), Mathematics, 2026](https://www.mdpi.com/2227-7390/14/2/346). Accessed 2026-12-31. Only the first ~100,000 characters were read.

[S1]: https://www.binance.com/en/support/faq/introduction-to-binance-futures-funding-rates-360033525031
[S2]: https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding
[S3]: https://www.binance.com/en/support/faq/delivery-and-settlement-of-quarterly-futures-a3401595e1734084959c61491bc0dbe3
[S4]: https://www.bis.org/publications/working-paper-1087-crypto-carry.pdf
[S5]: https://www.binance.com/en/support/faq/what-is-auto-deleveraging-adl-and-how-does-it-work-360033525471
[S6]: https://arxiv.org/pdf/2212.06888
[S7]: https://arxiv.org/html/2510.14435v4
[S8]: https://www.mdpi.com/2227-7390/14/2/346

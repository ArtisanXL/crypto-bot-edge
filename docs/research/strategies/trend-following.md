# Trend following

**Aliases:** time-series momentum, moving-average cross, breakout, Donchian channel.

## Summary

Hold an asset while its own price is rising and move to cash (or go short) when it is not. It gives many small losses and a few large gains. Of the directional strategies in this set, it has the best evidence in crypto, though that evidence has important limits.

## How it works

Three common entry rules, all computed on closed candles:

1. **Look-back return.** Go long if the return over the last N days is high enough.
2. **Moving-average cross.** Go long when a fast average of price is above a slow one, and exit when it drops below.
3. **Donchian breakout.** Go long when the price exceeds the highest high of the previous N days, and exit when it falls below the lowest low of the previous M days.

Then size and manage the position:

4. Size it so that hitting the stop loses a fixed share of equity: units = equity x risk share / (entry - stop).
5. Exit on the opposite signal or the stop.

**Worked example.** Equity is 10,000, the risk share 0.5%, the entry 100 and the stop 92. The risk budget is 50 and the distance to the stop is 8, so buy 50 / 8 = 6.25 units, a position worth 625. If the price gaps below 92, the loss will exceed 50.

## Key parameters

- Look-back length, holding period, and entry and exit rules.
- Long-only, or long and short.
- Position sizing; see [volatility targeting](volatility-targeting.md).

## When it works and when it fails

It works in long directional moves. It fails in sideways markets, where repeated false signals cause a run of small losses. It always gives back part of the gain before exiting.

## Costs and risks

Costs are moderate at daily frequency and grow with shorter look-backs. Drawdowns stay large: the best strategy in the main study below still lost 61.8% from peak to trough after costs [S1].

## Evidence

**Moderate.**

- Han, Kang and Ryu tested January 2014 to August 2023 with a cost of 15 basis points per trade (1 basis point is 0.01%). The best long-only rule, a 28-day look-back held for 5 days, had a Sharpe ratio (return per unit of volatility) of 1.51 against 0.84 for the market. Short-only versions mostly lost money. The authors warn that picking the best combination introduces look-ahead bias and call the result optimistic [S1].
- Liu and Tsyvinski found that Bitcoin's weekly return predicted the next one to four weeks, January 2011 to May 2018. They did not analyse trading costs [S2].
- Harvey et al. report that trend strategies mostly beat buy-and-hold on Sharpe ratio for Bitcoin (from May 2016) and Ether (from March 2017), both to June 2022 [S3].
- Zarattini et al. combine several Donchian look-backs on the 20 most liquid coins, using data since 2015, and report a Sharpe ratio above 1.5 net of fees [S4]. We read only the abstract.
- **Negative:** Hudson and Urquhart tested 14,919 technical rules on data to the end of 2017. Many were significant in-sample, but in the first half of 2018 Bitcoin returns were negative, while the other three coins stayed positive [S5].

## Fit for this project

- **Data:** daily or 4-hour candles.
- **Decision frequency:** once per closed candle.
- **Exchange features:** spot market or limit orders, and stop orders held on the exchange.
- **State to persist:** position, entry, stop, last processed candle.
- **Workers fit: Good.** Few decisions, little data, no speed requirement.

## Backtesting notes

- Trade on the candle after the signal, never at the close that produced it.
- Report a whole region of parameters. A single good setting among poor neighbours is probably luck.
- Keep a final period untouched until the end.
- Freqtrade's lookahead analysis can detect signals that use future candles [S6].
- Compare with buy-and-hold and with a constant position of the same average size. The best rule above was invested only about 48% of the time [S1].

## Sources

- **S1:** [Time-Series and Cross-Sectional Momentum in the Cryptocurrency Market: A Comprehensive Analysis under Realistic Assumptions (Han, Kang, Ryu)](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S2:** [Risks and Returns of Cryptocurrency (Liu, Tsyvinski), NBER Working Paper 24877](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S3:** [An Investor's Guide to Crypto (Harvey et al.), Journal of Portfolio Management, November 2022](https://people.duke.edu/~charvey/Research/Published_Papers/P164_An_investors_guide.pdf). Accessed 2026-12-31.
- **S4:** [Catching Crypto Trends; A Tactical Approach for Bitcoin and Altcoins (Zarattini, Pagani, Barbon), Swiss Finance Institute Research Paper](https://ideas.repec.org/p/chf/rpseri/rp2580.html). Accessed 2026-12-31. Abstract only.
- **S5:** [Technical trading and cryptocurrencies (Hudson, Urquhart), Annals of Operations Research, 2019](https://link.springer.com/article/10.1007/s10479-019-03357-1). Accessed 2026-12-31. Title and authors confirmed on the [Hull repository page](https://hull-repository.worktribe.com/output/2328042).
- **S6:** [Lookahead analysis, Freqtrade docs](https://www.freqtrade.io/en/stable/lookahead-analysis/). Accessed 2026-12-31.

[S1]: https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf
[S2]: https://www.nber.org/system/files/working_papers/w24877/w24877.pdf
[S3]: https://people.duke.edu/~charvey/Research/Published_Papers/P164_An_investors_guide.pdf
[S4]: https://ideas.repec.org/p/chf/rpseri/rp2580.html
[S5]: https://link.springer.com/article/10.1007/s10479-019-03357-1
[S6]: https://www.freqtrade.io/en/stable/lookahead-analysis/

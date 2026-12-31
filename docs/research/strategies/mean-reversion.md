# Mean reversion

**Aliases:** RSI bot, Bollinger Band bot, buy the dip, short-term reversal.

## Summary

Assume that a sharp move has overshot, trade against it, and exit when the price returns towards its average. The effect is measurable in crypto over short periods. The strongest recent evidence says it is too small to pay for normal fees.

## How it works

**Bollinger version**

1. Compute the average m and standard deviation s of the last N closes.
2. Compute z = (P - m) / s, which says how many standard deviations the price P is from its average.
3. Buy when z falls below -2. Exit when z returns to 0.
4. Stop out at a fixed loss or after a maximum holding time.

**RSI version**

1. Compute the Relative Strength Index: RSI = 100 - 100 / (1 + RS), where RS is the average gain divided by the average loss over N periods.
2. Buy when RSI drops below 30 and exit when it recovers, for example above 50.

**Worked example.** With m = 100 and s = 2, the entry is at 96 and the target at 100, a gross gain of 4.17%. If the average itself drifts down to 97 before the price recovers, the exit comes at 97, and the gain shrinks to 1.04%.

## Key parameters

- Look-back N, entry and exit thresholds, candle length.
- Stop and maximum holding time.
- An optional trend filter, such as trading only when a long average is rising.

## When it works and when it fails

It works in calm, range-bound markets and after forced selling that exhausts itself. It fails when a move is the start of a trend: every new low looks like a better entry.

## Costs and risks

The expected gain per trade is small, so fees and spread decide the result. Losses are larger than wins, which gives the same misleading win rate as [martingale DCA](martingale-dca.md).

## Evidence

**Weak after costs.**

- **Negative:** Kitron and Wengrowicz studied 15-minute candles from January 2025 to February 2026. Of 183 Binance pairs, 90% showed significant reversal, against 2.7% of 187 US stocks and funds. Yet the average edge peaked near 1.3 basis points per trade, before costs, against a 5 basis point round trip (1 basis point is 0.01%). No pair was profitable at that cost, and the signal was gone by four hours [S1].
- De Nicola found that Bitcoin tended to reverse after large moves, 2015-2018. Average profits per trade rose with candle length, reaching about 1.81% at two hours for some thresholds, before fees. The author suggests that this might survive fees [S2].
- A study of ten coins, January 2018 to January 2022, with a 0.1% fee, found that buying at oversold RSI levels returned 177.70% against 275.22% for holding. Using RSI in the opposite way, to follow trends, returned 329.24% [S3].

The last result suggests that RSI did better as a trend signal than as a reversal signal in that sample.

## Fit for this project

- **Data:** 15-minute to 4-hour candles.
- **Decision frequency:** every candle.
- **Exchange features:** limit orders, stops, and low maker fees (the fee for resting orders).
- **State to persist:** indicator windows, position, entry time.
- **Workers fit: Fair.** Easy to run, but the horizons with the clearest effect are also those most sensitive to fees and delay.

## Backtesting notes

- Set costs first. If the average gross trade does not exceed the round trip, stop there.
- A limit order that fills may do so because the price is moving through it. Assume that some of the best trades do not fill.
- Enter at the next candle's open, not at the close that triggered the signal.
- Do not judge by win rate. Include the losing trades still open at the end.
- Test the period before and after 2020 separately. The favourable Bitcoin result above is old.

## Sources

- **S1:** [Short-horizon mean reversion in cryptocurrency markets: a matched cross-market measurement (Kitron, Wengrowicz), arXiv 2608.21888, August 2026](https://arxiv.org/pdf/2608.21888). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S2:** [On the Intraday Behavior of Bitcoin (De Nicola), Ledger](https://ledger.pitt.edu/ojs/ledger/article/download/213/212/1232). Accessed 2026-12-31.
- **S3:** [Effectiveness of the Relative Strength Index Signals in Timing the Cryptocurrency Market (Zatwarnicki et al.), Sensors, 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9920669/). Accessed 2026-12-31. Only the first ~100,000 characters were read.

[S1]: https://arxiv.org/pdf/2608.21888
[S2]: https://ledger.pitt.edu/ojs/ledger/article/download/213/212/1232
[S3]: https://pmc.ncbi.nlm.nih.gov/articles/PMC9920669/

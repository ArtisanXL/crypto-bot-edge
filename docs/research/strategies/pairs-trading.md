# Pairs trading

**Aliases:** statistical arbitrage, spread trading, cointegration trading.

## Summary

Find two coins whose prices normally move together. When the gap between them becomes unusually wide, buy the cheap one and short the expensive one, then close when the gap narrows. Market direction largely cancels out, but the relationship itself can break. "Arbitrage" is misleading here, because nothing forces the prices to converge.

## How it works

1. Over a formation window, test candidate pairs for cointegration: a combination of the two prices that keeps returning to a stable average.
2. Estimate the hedge ratio b, giving the spread S = ln(PA) - b x ln(PB).
3. Compute z = (S - mean of S) / standard deviation of S.
4. If z > 2, short A and buy B. If z < -2, do the reverse.
5. Exit when z returns near 0. Stop out if z reaches, say, 4, or after a time limit.
6. Re-estimate the pair regularly and drop it if the relationship fails.

For each 1 of value in A, hold b of value in B.

**Worked example.** The spread averages 0.020 with a standard deviation of 0.012, and is now 0.050. So z = (0.050 - 0.020) / 0.012 = 2.5. Short 1,000 of A and, with b = 1, buy 1,000 of B. A full return to the average earns about 0.030 x 1,000 = 30. Four fills at an assumed 0.05% cost 2, plus funding on the short.

## Key parameters

- Formation and trading window lengths.
- Entry, exit and stop thresholds.
- Number of pairs, and the candle length.

## When it works and when it fails

It works when two assets share the same drivers and gaps come from temporary order flow. It fails when one coin changes for good, such as after a hack, a token unlock or a new listing. The gap then keeps widening.

## Costs and risks

Each trade has four fills and may pay funding, the periodic payment between holders of perpetual futures. If only one side fills, the position becomes a directional bet. The short side can be liquidated even when the pair as a whole is fine.

## Evidence

**Mixed, and highly sensitive to costs.**

- Fil and Kristoufek tested 26 Binance coins. The common daily method returned -0.07% a month, while a 5-minute version returned 11.61%. The strategies underperformed benchmarks overall and were sensitive to costs and execution timing [S1]. The abstract does not give the sample period.
- Tadi and Kortchemski report Sharpe ratios of about 7 on BitMEX minute data, over 39 trading weeks from December 2018. They do not clearly state the fee used in the backtest [S2]. Values that high over such a short time deserve suspicion.
- A 2026 study of hourly Binance futures charged 0.05% per execution and tested on 2025. A learned policy beat its rule-based baseline, but with a p-value near 0.06, just short of the usual 0.05 threshold. Switching off its risk controls raised the maximum drawdown from 35.27% to 65.09% [S3].
- Another 2026 study reports a Sharpe ratio of 1.37 but does not model transaction costs [S4].

## Fit for this project

- **Data:** synchronised candles for many coins, plus funding rates.
- **Decision frequency:** hourly to daily. Faster versions suit this platform poorly.
- **Exchange features:** perpetual futures for shorting, and reduce-only orders.
- **State to persist:** pair list, hedge ratios, spread statistics, status of both legs.
- **Workers fit: Fair.** Hourly signals are easy. Two-leg execution and recovery from a half-filled trade are the hard part. Run the pair search offline.

## Backtesting notes

- Choose pairs only from the formation window, never from the full history.
- Testing hundreds of pairs guarantees some false positives. Correct for the number tested.
- Charge all four fills, plus funding.
- Delay execution by at least one candle and check how much profit remains.
- Include coins that were later delisted.

## Sources

- **S1:** [Pairs Trading in Cryptocurrency Markets (Fil, Kristoufek), IEEE Access, 2020](https://doaj.org/article/8fbfa5ffeaae44a5a4c635f23f5ca05c). Accessed 2026-12-31. Abstract only.
- **S2:** [Evaluation of Dynamic Cointegration-Based Pairs Trading Strategy in the Cryptocurrency Market (Tadi, Kortchemski), arXiv 2109.10662](https://arxiv.org/pdf/2109.10662v1). Accessed 2026-12-31.
- **S3:** [Dynamic Multi-Pair Trading Strategy in Cryptocurrency Markets with Deep Reinforcement Learning (Lebiedź, Ślepaczuk), arXiv 2606.04574](https://arxiv.org/html/2606.04574). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S4:** [Deep learning-based pairs trading: real-time forecasting of co-integrated cryptocurrency pairs (Tsoku, Makatjane), Frontiers in Applied Mathematics and Statistics, 2026](https://www.frontiersin.org/articles/10.3389/fams.2026.1749337/full). Accessed 2026-12-31. Only the first ~100,000 characters were read.

[S1]: https://doaj.org/article/8fbfa5ffeaae44a5a4c635f23f5ca05c
[S2]: https://arxiv.org/pdf/2109.10662v1
[S3]: https://arxiv.org/html/2606.04574
[S4]: https://www.frontiersin.org/articles/10.3389/fams.2026.1749337/full

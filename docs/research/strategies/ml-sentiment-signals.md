# Machine learning and sentiment signals

**Aliases:** AI trading bot, predictive model, news or social media sentiment, LLM signals.

## Summary

Train a model on past prices, volumes or text to predict the next return, then trade the prediction. This is a way of producing signals, not a separate trading strategy, and it needs the same execution and risk rules as the others. Published results are often positive, but short test periods, costs and data errors make many of them fragile.

## How it works

1. Define the target, for example whether the next day's return is positive.
2. Build features that were known at decision time: past returns, volatility, volume, funding or a sentiment score.
3. Train on an early period, choose settings on a second, and test once on a third.
4. Convert the forecast into a position, trading only when the expected gain exceeds costs.
5. Retrain on a fixed schedule, and stop when live results leave the expected range.

For sentiment, a language model or word list scores each text, for example from -1 to 1. The scores are averaged per coin and period, then used as a feature.

**Worked example.** A model is right 53% of the time, and the average gain and loss are both 1%. The expected gross gain is 0.53 x 1% - 0.47 x 1% = 0.06% per trade. With a round-trip cost of 0.1%, every trade loses 0.04% on average, although the model really does predict.

## Key parameters

- Prediction horizon, feature set and model complexity.
- Training window and retraining schedule.
- Minimum forecast needed to trade.

## When it works and when it fails

It can work when a stable pattern exists and is larger than costs. It fails when the market changes, when competitors find the same pattern, or when the model has memorised noise. A complex model on a few thousand daily candles is especially exposed.

## Costs and risks

Turnover is often high. Data and model upkeep is a continuing cost. Text sources can be manipulated, delayed or changed later. A language model may also have seen the test period during its own training.

## Evidence

**Mixed and fragile.**

- Fischer, Krauss and Deinert applied a random forest to 40 coins and report 7.1 basis points a day after costs of 15 basis points per half-turn (1 basis point is 0.01%). The test covered only June to September 2018 [S1].
- Sebastião and Godinho tested from April 2018 to March 2019. With round-trip costs of 0.5%, their best combination returned 9.62% a year for Ether and 5.73% for Litecoin [S2]. Before costs, the figures were 44.65% and 34.86%.
- **Negative:** the CTREND machine-learning factor looked strong in its original paper. A 2026 re-examination corrected timing, indicator and data errors, and its Sharpe ratio (return per unit of volatility) fell to 0.01 [S3].
- **Sentiment:** one study of five coins, February 2020 to August 2025, with 0.1% costs, combined news sentiment and technical signals. It reached a Sharpe ratio of 0.71, against 0.70 for simple momentum, and sentiment alone reached 0.60. Its maximum drawdown was about 82% [S4].

In that last study, sentiment added almost nothing beyond price momentum.

## Fit for this project

- **Data:** long, clean histories. Text needs a paid or rate-limited source.
- **Decision frequency:** hourly to daily.
- **Exchange features:** the same as the strategy that uses the signal.
- **State to persist:** model version, features, forecasts and results.
- **Workers fit: Fair.** Train elsewhere. Small models can run within 128 MB, while text scoring would call an outside service.

## Backtesting notes

- Split by time, never at random, and leave a gap between training and test periods.
- Compute scaling and feature selection on training data only.
- Record how many models were tried. The best of 100 will look good by chance.
- Compare against a simple [trend rule](trend-following.md) after costs. If the model does not win clearly, use the simple rule.
- Store text with the time it was received, not the time it claims.

## Sources

- **S1:** [Statistical Arbitrage in Cryptocurrency Markets (Fischer, Krauss, Deinert), JRFM, 2019](https://econpapers.repec.org/RePEc:gam:jjrfmx:v:12:y:2019:i:1:p:31-:d:205554). Accessed 2026-12-31. Abstract only.
- **S2:** [Forecasting and trading cryptocurrencies with machine learning under changing market conditions (Sebastião, Godinho), Financial Innovation, 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC7785332). Accessed 2026-12-31.
- **S3:** [The Cryptocurrency Trend Factor Revisited (Pang, Wang), arXiv 2611.01951, October 2026](https://arxiv.org/pdf/2611.01951). Accessed 2026-12-31. Only the first ~100,000 characters were read.
- **S4:** [Sentiment-Aware Mean-Variance Portfolio Optimization for Cryptocurrencies (Chen), arXiv 2508.16378](https://arxiv.org/pdf/2508.16378v2). Accessed 2026-12-31.

[S1]: https://econpapers.repec.org/RePEc:gam:jjrfmx:v:12:y:2019:i:1:p:31-:d:205554
[S2]: https://pmc.ncbi.nlm.nih.gov/articles/PMC7785332
[S3]: https://arxiv.org/pdf/2611.01951
[S4]: https://arxiv.org/pdf/2508.16378v2

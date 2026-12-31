# Scheduled DCA

**Aliases:** dollar-cost averaging, recurring buy, cost averaging.

## Summary

Buy a fixed cash amount at fixed intervals, whatever the price. This is an accumulation rule, not a source of trading profit: results depend almost entirely on whether the asset rises. Its value here is as a simple first bot and as a benchmark that other strategies must beat.

## How it works

1. Choose an asset, an amount A and an interval, such as 50 USDT every Monday.
2. At each interval, buy A / P units, where P is the current price.
3. Repeat. The average cost is total cash spent divided by total units bought.
4. Exits are not part of the rule. Decide separately on a target, a date or a rebalancing rule.

**Worked example.** Invest 100 at prices of 100, 50 and 100. Units bought are 1 + 2 + 1 = 4 for 300 spent, so the average cost is 75, below the average price of 83.33. This always happens when prices vary, because a fixed amount buys more units when the price is low. It does not mean the method beats investing everything on day one: that would have been worth 300 at the end, against 400 here, but with prices of 100, 150 and 200 the lump sum would win (600 against 433.33).

## Key parameters

- Interval and amount per purchase.
- Total budget and end date.
- Order type. A limit order may save fees but can miss the purchase.

## When it works and when it fails

It helps when the price falls early and recovers later. It lags a lump sum when the price rises steadily, because cash sits idle. If the asset falls and never recovers, it loses money like any other long position.

## Costs and risks

Costs are one fee per purchase plus the spread (the gap between the best buy and sell prices). Very small purchases can fall below the exchange's minimum order value [S1]. The full market risk remains, and there is no stop.

## Evidence

**Moderate, and against it on raw return.** Vanguard compared investing a lump sum with spreading it over three months, using MSCI World index data from 1976 to 2022. The lump sum won 68% of the time, although cost averaging beat staying in cash about 69% of the time [S2]. The study covers shares and bonds, not crypto.

For Bitcoin we found only a master's dissertation, covering 2016-2024. The lump sum ended with more money: about 213 million USD against 177 million for a 12-month DCA, each starting from 1 million. DCA had the better Sharpe ratio (return per unit of volatility), about 1.05 against 0.79 [S3]. This is one path in a strongly rising market, so it is weak support for either choice. We found no primary evidence that DCA itself produces excess return.

## Fit for this project

- **Data:** current price only.
- **Decision frequency:** daily to monthly.
- **Exchange features:** spot market or limit orders, balance query.
- **State to persist:** schedule, last completed run, purchase history, client order ID for each run.
- **Workers fit: Good.** The easiest strategy here to operate. The real engineering task is making each run idempotent, meaning a retry never buys twice.

## Backtesting notes

- Test many start dates, not one. The result depends heavily on the first and last price.
- Compare with a lump sum using the same total cash, and state what idle cash earns.
- Return on "money invested so far" is not comparable with return on a full initial sum. Use one method for both.
- Testing only coins that are still large today overstates results. This is survivorship bias.

## Sources

- **S1:** [Filters, Binance Spot API docs](https://developers.binance.com/docs/binance-spot-api-docs/filters). Accessed 2026-12-31.
- **S2:** [Cost averaging: Invest now or temporarily hold your cash?, Vanguard Research (Finlay, Zorn), February 2023](https://corporate.vanguard.com/content/dam/corp/research/pdf/cost_averaging_invest_now_or_temporarily_hold_your_cash.pdf). Accessed 2026-12-31.
- **S3:** [A Comparative Study of Investment Strategies in the Cryptocurrency Market, master's dissertation (N. A. C. Rodrigues), Polytechnic of Leiria, 2025](https://iconline.ipleiria.pt/bitstreams/908312a8-3a0d-48cd-9a5d-ca31a035e591/download). Accessed 2026-12-31. Only the first ~100,000 characters were read.

[S1]: https://developers.binance.com/docs/binance-spot-api-docs/filters
[S2]: https://corporate.vanguard.com/content/dam/corp/research/pdf/cost_averaging_invest_now_or_temporarily_hold_your_cash.pdf
[S3]: https://iconline.ipleiria.pt/bitstreams/908312a8-3a0d-48cd-9a5d-ca31a035e591/download

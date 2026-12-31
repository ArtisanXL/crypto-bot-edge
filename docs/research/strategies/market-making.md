# Market making

**Aliases:** liquidity provision, spread capture, Avellaneda-Stoikov, pure market making.

## Summary

Keep a buy order just below the market price and a sell order just above it, and earn the spread between them when both fill. The Avellaneda-Stoikov model shifts both quotes to avoid collecting too much inventory. The theory is elegant, but live evidence shows that orders tend to fill exactly when the price is about to move against them.

## How it works

1. Estimate the mid price s (halfway between best bid and ask), the volatility and the order flow.
2. Compute a reservation price, the price at which you are indifferent to trading given your holdings: r = s - q x g x v x (T - t).
3. Compute the total spread: d = g x v x (T - t) + (2 / g) x ln(1 + g / k).
4. Quote a bid at r - d/2 and an ask at r + d/2.
5. Refresh the quotes when the price, the inventory or time changes.

Here q is inventory in units, g is risk aversion, v is variance (volatility squared), T - t is the time left in the session, and k describes how fast the chance of a fill drops as quotes move away from the mid price [S1].

**Worked example.** Take s = 100, q = 2, g = 0.1, v = 4, T - t = 0.5 and k = 1.5. Then r = 100 - 2 x 0.1 x 4 x 0.5 = 99.60. The spread is 0.2 + 20 x ln(1.0667) = 1.491. The bid is 98.85 and the ask is 100.35. Both sit lower than usual, so the bot is more likely to sell its excess stock.

## Key parameters

- Risk aversion. Hummingbot suggests that common values lie between 1 and 20 in its own version [S2], which is not the scale of the example above.
- Order size, refresh time, target inventory and minimum spread.
- Maximum inventory, as a hard limit.

## When it works and when it fails

It works in active markets without strong direction, and with very low or negative maker fees (the fee for resting orders). It fails in trends and news, when one side keeps filling and inventory loses value.

## Costs and risks

The central risk is adverse selection: better-informed traders hit your order just before the price moves. Slow cancellation makes it worse. On futures, unwanted inventory can also be liquidated.

## Evidence

**Theory strong, practical profitability weak.**

- In the original simulations (1,000 runs, no fees), the inventory-aware strategy made 65.0 against 68.4 for simple symmetric quotes, with roughly half the variability: standard deviation 6.6 against 12.7. It lowers risk and does not raise profit [S1]. The model assumes a price with no trend.
- **Negative:** Albers et al. placed 232,897 minimum-size maker orders live on Binance's Bitcoin perpetual during one week in February 2024. They found that orders more likely to fill had worse returns afterwards, which made commonly cited strategies "highly unprofitable" [S3]. The fee tier they describe pays a rebate of 0.5 basis points (0.005%), better than a normal account gets.

We found no primary evidence that a slow bot on standard fees is profitable.

## Fit for this project

- **Data:** live order book and trades.
- **Decision frequency:** sub-second to seconds.
- **Exchange features:** post-only orders, fast cancel and replace, streaming data, maker rebates.
- **State to persist:** live quotes, inventory, volatility estimate, session clock.
- **Workers fit: Poor.** Without co-location (servers placed next to the exchange), quotes go stale and get picked off. Frequent replacement also uses up request limits, which Binance applies per IP address [S4]; ours are shared. Quoting wide on an illiquid pair needs less speed, but adverse selection remains.

## Backtesting notes

- Candle data cannot test this. You need order book and trade data, and an estimate of your place in the queue.
- Never assume a fill because the price touched your quote. Require it to trade through.
- Measure the price move 1, 10 and 60 seconds after every fill. This shows adverse selection directly.
- Separate profit from spread, inventory and rebates.
- A small live test is worth more than a long simulation.

## Sources

- **S1:** [High-frequency trading in a limit order book (Avellaneda, Stoikov)](https://math.nyu.edu/%7Eavellane/HighFrequencyTrading.pdf). Accessed 2026-12-31. Equation symbols were lost in text extraction; the formulas here were restored in standard notation, so check them against the PDF before coding.
- **S2:** [Avellaneda Market Making, Hummingbot docs](https://hummingbot.org/strategies/v1-strategies/avellaneda-market-making/). Accessed 2026-12-31.
- **S3:** [The Market Maker's Dilemma: Navigating the Fill Probability vs. Post-Fill Returns Trade-Off (Albers, Cucuringu, Howison, Shestopaloff), arXiv 2502.18625](https://arxiv.org/html/2502.18625v2). Accessed 2026-12-31. The later results sections were not read.
- **S4:** [Limits, Binance Spot REST API docs](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits). Accessed 2026-12-31.

[S1]: https://math.nyu.edu/%7Eavellane/HighFrequencyTrading.pdf
[S2]: https://hummingbot.org/strategies/v1-strategies/avellaneda-market-making/
[S3]: https://arxiv.org/html/2502.18625v2
[S4]: https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits

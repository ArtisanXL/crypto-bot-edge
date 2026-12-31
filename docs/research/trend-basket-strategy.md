# Trend basket strategy

Research date: 2026-12-31. Items marked **(ours)** are inferences or design proposals, not findings from a source.

**Correction.** The first version of this note read "trend bucket" as sorting trend strength into discrete buckets. The owner meant a *trend basket*: one long-only trend rule applied to a basket of coins. This version replaces the specification, baselines and backtest plan.

## 1. Answer

- **What it is.** A long-only breakout strategy over a basket of liquid coins. Each coin is held by several Donchian channel models with lookbacks from 5 to 360 days. A model buys at a new closing high and leaves on a trailing stop. Volatile coins get less money.
- **Source.** [Zarattini, Pagani and Barbon, "Catching Crypto Trends"](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf).
- **Does evidence support it?** Better than for the bucket reading. The paper reports a net Sharpe of 1.57 and an 11% maximum drawdown for 20 coins, 2015 to March 2025. This is one historical study by the authors who designed the rule, and it includes crypto's strongest early years.
- **Recommendation (ours).** Reproduce it on 12 fixed coins with the code committed to this repository, then paper trade. Do not build live execution before the reproduction passes the criteria in section 5.

An earlier test by the owner on 12 coins exists, but its code was not found, so its results cannot be checked yet. They are not used as evidence here.

## 2. Published rules and results

| Element | [Paper](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf) |
|---|---|
| Lookbacks | 5, 10, 20, 30, 60, 90, 150, 250, 360 days, equal weight |
| Channel | Highest and lowest *close* of the last `n` days; midpoint is their average |
| Entry | Close reaches the upper channel |
| Exit | Close falls below the trailing stop, which is the higher of the previous stop and today's midpoint |
| Size | `min(25% / annualized volatility, 200%)`, 90-day volatility |
| Universe | Listed 365+ days, median daily volume of $2M+ over 30 days, no stablecoins or wrapped tokens; top 20, equal capital, reselected monthly |
| Resizing | Only when the gap to target exceeds 20%; entries and exits are immediate |
| Costs | 10 bps per trade. The parts we read do not discuss funding or borrowing costs |
| Timing | Day `t` return uses the weight from the end of day `t-1` |

| Coins | CAGR | Sharpe | Maximum drawdown |
|---|---|---|---|
| 5 | 18% | 1.44 | 14% |
| 10 | 18% | 1.50 | 12% |
| 20 | 18% | 1.57 | 11% |
| 50 | 16% | 1.54 | 11% |

Source: [Table 4](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf), net of 10 bps. Going from 10 to 20 coins changes little, so 12 coins is a reasonable size **(ours)**.

**Fast models are cost-sensitive.** On Bitcoin, the 5-day model's CAGR falls [from 34% to 18% at 50 bps](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf). Longer lookbacks suffer less.

**Few independent trades.** The 360-day Bitcoin model made only [5 trades](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf) in ten years, so its own statistics mean little.

## 3. Wider evidence

### Does stronger trend mean higher return?

This matters only if position size is ever scaled by trend strength. The basket does not do that directly, although more models are long when a trend is broad.

| Study | Sample | Result across buckets | Costs and test status |
|---|---|---|---|
| [Liu and Tsyvinski](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf), Table 15 | Bitcoin, 2011-01 to 2018-05 | Next-week mean return, low to high quintile: 2.60%, 0.27%, 1.15%, 3.75%, 11.22%. **Not monotonic** | Costs not mentioned; full-sample cutoffs |
| Same, Table 17 | Cutoffs from the first two years only | 3.35%, 0.39%, 1.33%, 3.25%, 7.88%. **Not monotonic** | Costs not mentioned; cutoffs free of look-ahead |
| [Han, Kang and Ryu](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf) | Crypto market portfolio, 2014-01 to 2023-08 | Top quintile tends to continue; bottom quintile shows no momentum and sometimes weak reversal | Transition frequencies, not returns |
| [Liu, Tsyvinski and Wu](https://www.nber.org/papers/w25882.pdf), Table 4 | 1,707 coins above $1M market cap, 2014 to 2018 | Cross-sectional. Monotonic at 2 and 4 weeks; at 1 week the top quintile (2.1%) trails the fourth (4.2%) | Gross |
| [CTREND](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747), Table 3 | 3,000+ coins, 2015-04 to 2022-05 | Cross-sectional. Monotonic: 0.12% to 3.98% per week | Gross here; net results below |
| [Schmidhuber](https://arxiv.org/pdf/2006.07847) | 24 futures, 1990 to 2019; not crypto | Next-day return rises with trend strength, then falls to zero "somewhere below trend strength 2" | Costs not modelled; cross-validated |

**Reading (ours).** Time-series evidence in crypto sits mainly in the top buckets. Monotonicity is documented for *cross-sectional* sorts, which are a different strategy. The futures result is a warning that the strongest bucket may deserve less exposure, not more.

### Evidence for

- **Time-series rule on the whole market.** Han, Kang and Ryu go long the market when its past return is in the top third of its history, otherwise hold cash. With a 28-day lookback and 5-day holding period, [Sharpe is 1.51 against 0.84 for the market](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf), net of 15 bps per trade. The pair was chosen in sample, and the authors acknowledge look-ahead bias in that choice.
- **Cross-sectional trend survives modelled costs.** CTREND's long-short return stays at [2.90% to 2.35% per week net](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747) for costs of 30/40 to 50/60 bps (long/short leg), despite 68% weekly turnover.
- **A neutral zone can cut turnover.** In 75 futures (1975 to 2013), taking no position unless the trend t-statistic passes ±2 [cut turnover by 66%](https://spiral.imperial.ac.uk/bitstream/10044/1/41472/4/SSRN-id2140091.pdf). Gross Sharpe was 0.99 against 1.04 for the sign rule, an insignificant difference. At 50 bps costs it was 0.95 against 0.92.
- **Foundation.** [Moskowitz, Ooi and Pedersen](https://fairmodel.econ.yale.edu/ec439/jpde.pdf) report a diversified Sharpe above 1 across 58 instruments (1985 to 2009), using only the sign of the past return and volatility-scaled positions. We found no discussion of costs in the part we read.

### Evidence against

- **Trend may not be predictability.** [Huang et al.](https://core.ac.uk/download/287750773.pdf) test 55 assets (1985 to 2015). The pooled t-statistic of 4.34 falls short of bootstrapped 5% critical values (4.83 and 12.53), and a rule using only historical mean returns performs about the same. This makes a volatility-sized basket without a trend filter an essential baseline.
- **Shorts look poor.** In Han, Kang and Ryu, nearly all short-only time-series portfolios lose money even before costs, and [most cross-sectional short-only portfolios are liquidated](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf).
- **Results depend on the sample.** [Grobys and Sapkota](https://ideas.repec.org/a/eee/ecolet/v180y2019icp6-10.html) find no significant momentum in 143 cryptocurrencies, 2014 to 2018 (abstract only).
- **Crashes.** [Daniel and Moskowitz](https://www.nber.org/papers/w20439) find momentum losses cluster in "panic" states, after declines, in high volatility and during rebounds (abstract only; cross-sectional).
- **Decay.** Across published equity predictors, returns are ["26% lower out-of-sample and 58% lower post-publication"](https://www.gwern.net/doc/economics/2016-mclean.pdf). Applying this to crypto is our inference.
- **Treat headline backtests with care.** [AdaptiveTrend](https://arxiv.org/pdf/2602.11708) reports Sharpe 2.41 net of 4 bps on 150+ perpetuals. It re-optimizes monthly, does not mention survivorship, and gives inconsistent test periods (to 2024 in one section, October 2025 in another).

## 4. Candidate specification

Rules follow the paper. Deviations are **ours** and untested.

**Data.** Daily candles, 00:00 to 24:00 UTC. `C[t]` is the close of day `t`. `v[t]` is the 90-day standard deviation of daily returns times `sqrt(365)`.

**Per coin and lookback `n`:**

```text
upper[t] = max(C[t-n+1 .. t])
lower[t] = min(C[t-n+1 .. t])
mid[t]   = (upper[t] + lower[t]) / 2

if flat and C[t] >= upper[t]:  long, stop[t] = mid[t]
if long and C[t] < stop[t-1]:  flat
if long and still held:        stop[t] = max(stop[t-1], mid[t])
```

**Coin weight**, for `N` coins and 9 lookbacks:

```text
weight = (1 / N) * (number of long models / 9) * min(0.25 / v[t], 1)
```

| Deviation from the paper | Reason |
|---|---|
| Size cap of 100% instead of 200% | No leverage, so it runs on spot |
| 12 coins instead of 20 | The owner's proposal; fewer small orders |
| Universe fixed at the start of 2021, as a first run | Avoids choosing today's winners. The monthly point-in-time universe is the second run |

**Resizing.** Trade when a model enters or exits, or when the weight is more than 20% away from target. A zero target always closes the position.

**Timing.** Compute after the 00:00 UTC close from closed candles only. Assume fills at the 00:05 to 00:35 UTC volume-weighted price, never at the signal close. Repeat with a one-day delay as a stress test.

**Order size.** With capital `K`, one model on one coin is worth at most `K / 108`. For $200 that is $1.85, and for $1,000 it is $9.26, before volatility scaling. Combine all models of a coin into one net order, and skip orders below the exchange minimum. Capital needs must be measured in the backtest with real minimum order values.

**Protective stop.** On the exchange, place one stop per coin below the lowest active model stop as crash protection. The strategy itself exits on the daily close.

## 5. Backtest plan (ours)

**Baselines.** Same coins, dates, timing and costs:

1. Buy and hold Bitcoin.
2. Buy and hold the equal-weight basket.
3. The basket with volatility sizing but no trend filter.
4. A single 20-day entry model, to test whether nine lookbacks help.
5. Random timing: the same holding periods placed on random dates, 1,000 draws. Shift all coins together, because independent shifts understate how much they move as one.

**Pre-registered variants (four in total):** primary; monthly point-in-time universe; lookbacks of 20 days and longer only; idle cash earning a separately reported yield. Any later variant raises the count. Earlier strategies the owner tested before this one count too. Report the [Deflated Sharpe Ratio](https://papers.ssrn.com/abstract=2460551), which corrects for multiple testing and non-normal returns.

**Data split.** There is no clean historical holdout. The paper covers data to 19 March 2025, and the owner's earlier test covered the years up to the end of 2026. Report 2021 to March 2025 and April 2025 onward separately; only the second period is after the paper's sample. Paper trading from now on is the only fully unseen test.

**Universe.** Use the 12 largest eligible coins by trailing volume on 2021-01-01, and keep coins that later collapsed or were delisted. The exact list must be recorded before the first run.

**Costs.** Charge fee plus half-spread plus slippage on every fill. Run 10, 20 and 40 bps per side. For perpetuals, apply each historical funding payment while the position is open.

**Metrics.** Net CAGR, Sharpe, Sortino, maximum drawdown, Calmar, turnover, cost drag, time invested, and results by year and by asset..

**Kill criteria.** Do not move to paper trading if any of these holds at 20 bps per side:

- Net Sharpe is not above the volatility-sized basket without a trend filter.
- The strategy beats fewer than 95% of the random-timing draws over the full period.
- Net return after March 2025 is worse than the volatility-sized basket *and* drawdown is not smaller.
- One coin supplies more than half of total profit.
- A one-day delay removes more than half of the Sharpe.

**Limited statistical power.** Twelve coins move together, so they are far fewer than twelve independent tests. Report block-bootstrap intervals. Expect long losing stretches: trend rules earn most of their profit in a few periods.

## 6. Costs and data

Examples only; no exchange has been chosen. Checked 2026-12-31.

| Item | Binance USD-M futures | Bybit |
|---|---|---|
| Base fees | Current rate not verified. The [FAQ's worked example](https://www.binance.com/support/faq/360033544231) uses 0.02% maker, 0.05% taker | [VIP 0](https://www.bybit.com/en/help-center/article/Trading-Fee-Structure): perpetual 0.020% maker, 0.055% taker; spot 0.10% both. Regional rates may differ |
| Funding | [Position value × rate](https://www.binance.com/en/support/faq/360033525031); positive rate means longs pay. Default every 8 hours, but intervals can change | [Position value × rate](https://www.bybit.com/en/help-center/article/Funding-fee-calculation), only if held at the funding time. Intervals vary by pair |
| Candles | ["Uniquely identified by their open time"](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api); returns open and close times | [Close is the last traded price while the candle is open](https://bybit-exchange.github.io/docs/v5/market/kline); newest first |

Implications (ours):

- Accept a candle only if `openTime + interval <= exchange server time`. Otherwise an unfinished candle can leak into the signal.
- Store actual funding timestamps. Do not hard-code three payments a day.
- Funding can outweigh fees. As illustration only, a constant 0.01% every 8 hours costs a long about 11% a year on notional.
- Historical spread and slippage must be measured or stressed; fee pages do not supply them.

## 7. Runtime fit (ours unless linked)

- Keep the strategy a pure module: closed candles, previous model states and config in; new states, target weight and reason out. Backtest and live bot share it.
- A daily or 4h cadence suits a Workers cron, which [runs on UTC](https://developers.cloudflare.com/workers/configuration/cron-triggers/), or a Durable Object alarm. Trigger a few minutes after the close and check that the candle is final.
- Alarms have ["guaranteed at-least-once execution"](https://developers.cloudflare.com/durable-objects/api/alarms), so a run can repeat. Key each run by strategy version, asset and candle open time. Use deterministic client order IDs, and reconcile actual positions before sending the difference to target.
- Persist each model's position and trailing stop. With 12 coins and 9 lookbacks that is 108 small records, and they can be rebuilt by replaying candles after a loss.

## 8. Open questions for the owner

1. Which 12 coins did the earlier test use, and does its code still exist?
2. Spot is assumed. Is that right?
3. Which exchange and account fee tier?
4. How much capital? Small accounts may fail minimum order sizes.
5. What maximum drawdown is acceptable?
6. Should idle cash earn yield? That adds platform and stablecoin risk that a price backtest does not show.

## Sources

Papers were read through a page-extraction tool, not line by line. "Partial" means part of the text was not returned.

| Source | Access |
|---|---|
| [Liu and Tsyvinski, Risks and Returns of Cryptocurrency (NBER w24877)](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf) | Full text, partial; working paper, not the 2021 journal version |
| [Liu, Tsyvinski and Wu, Common Risk Factors in Cryptocurrency (NBER w25882)](https://www.nber.org/papers/w25882.pdf) | Full text; working paper |
| [Han, Kang and Ryu, Time-Series and Cross-Sectional Momentum in the Cryptocurrency Market](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf) | Full text, partial |
| [A Trend Factor for the Cross Section of Cryptocurrency Returns (JFQA)](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747) | Full text |
| [Zarattini, Pagani and Barbon, Catching Crypto Trends](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf) | Full text, partial; figures not readable |
| [Bui and Nguyen, AdaptiveTrend (arXiv 2602.11708)](https://arxiv.org/pdf/2602.11708) | Full text |
| [Grobys and Sapkota, Cryptocurrencies and Momentum](https://ideas.repec.org/a/eee/ecolet/v180y2019icp6-10.html) | Abstract |
| [Moskowitz, Ooi and Pedersen, Time Series Momentum](https://fairmodel.econ.yale.edu/ec439/jpde.pdf) | Full text, partial |
| [Baltas and Kosowski, Demystifying Time-Series Momentum Strategies](https://spiral.imperial.ac.uk/bitstream/10044/1/41472/4/SSRN-id2140091.pdf) | Full text, partial |
| [Huang, Li, Wang and Zhou, Time Series Momentum: Is It There?](https://core.ac.uk/download/287750773.pdf) | Full text |
| [Schmidhuber, Trends, Reversion, and Critical Phenomena in Financial Markets](https://arxiv.org/pdf/2006.07847) | Full text |
| [Daniel and Moskowitz, Momentum Crashes (NBER w20439)](https://www.nber.org/papers/w20439) | Abstract |
| [McLean and Pontiff, Does Academic Research Destroy Stock Return Predictability?](https://www.gwern.net/doc/economics/2016-mclean.pdf) | Abstract, from hosted PDF |
| [Bailey and López de Prado, The Deflated Sharpe Ratio](https://papers.ssrn.com/abstract=2460551) | Abstract |
| Binance, Bybit and Cloudflare documentation, linked inline | Full pages |

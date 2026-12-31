# Trend bucket strategy

Research date: 2026-12-31. Items marked **(ours)** are inferences or design proposals, not findings from a source.

## 1. Answer

- **What it is.** We found no established strategy called "trend bucket". Our working meaning: score each asset's trend from past prices, sort the score into a few ordered buckets (strong down to strong up), and map each bucket to a target position size.
- **Does evidence support it?** Partly. Crypto studies support being long after strong positive trends. They do not show returns rising steadily across time-series buckets, and they give little support for shorting the bottom bucket. We found no study showing that buckets beat a plain sign rule or a continuous signal in crypto.
- **Recommendation (ours).** Backtest it, long/flat only, as a cheap test against simpler rules. Do not build live execution for it first. If buckets do not beat the simpler rules after costs, use the simpler rule.

## 2. Name and meanings

We searched the exact phrases "trend bucket" and "trend buckets" with crypto, TradingView, GitHub, Robot Wealth and multi-strategy terms. No result defined a named strategy. This is absence from our searches, not proof that none exists. [BTC_10Strategy](https://github.com/skarletbutler231/BTC_10Strategy) is unrelated: in the part we could read, "bucket" refers to moon-phase bins.

| Candidate meaning | Closest source | Difference |
|---|---|---|
| **Time-series trend-strength buckets (our working meaning)** | [Liu and Tsyvinski](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf) sort Bitcoin's own past returns into quintiles; [Han, Kang and Ryu](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf) trade terciles of past market returns | Compares an asset with its own history |
| Cross-sectional quantile portfolios | [Liu, Tsyvinski and Wu](https://www.nber.org/papers/w25882.pdf); [CTREND](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747) | Ranks coins against each other; can hold falling coins |
| Buckets as a research tool | [Robot Wealth](https://robotwealth.com/trading-signals-in-high-definition/) splits signal values into "10 equal buckets" to inspect average effects | Analysis, not a position rule |
| A "trend" risk sleeve in a multi-strategy portfolio | Plausible usage; our searches found no source using the phrase this way | Capital allocation, not a signal |

## 3. Evidence

### Do returns rise across buckets?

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

- **Closest published relative.** Han, Kang and Ryu go long the market when its past return is in the top third of its history, otherwise hold cash. With a 28-day lookback and 5-day holding period, [Sharpe is 1.51 against 0.84 for the market](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf), net of 15 bps per trade. The pair was chosen in sample, and the authors acknowledge look-ahead bias in that choice.
- **Trend ensembles.** [Zarattini, Pagani and Barbon](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5209907) combine Donchian models with volatility sizing over the 20 most liquid coins. They report net-of-fee Sharpe above 1.5 and 10.8% annualized alpha versus Bitcoin on survivorship-bias-free data since 2015. We read the abstract only.
- **Cross-sectional trend survives modelled costs.** CTREND's long-short return stays at [2.90% to 2.35% per week net](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747) for costs of 30/40 to 50/60 bps (long/short leg), despite 68% weekly turnover.
- **A neutral zone can cut turnover.** In 75 futures (1975 to 2013), taking no position unless the trend t-statistic passes ±2 [cut turnover by 66%](https://spiral.imperial.ac.uk/bitstream/10044/1/41472/4/SSRN-id2140091.pdf). Gross Sharpe was 0.99 against 1.04 for the sign rule, an insignificant difference. At 50 bps costs it was 0.95 against 0.92.
- **Foundation.** [Moskowitz, Ooi and Pedersen](https://fairmodel.econ.yale.edu/ec439/jpde.pdf) report a diversified Sharpe above 1 across 58 instruments (1985 to 2009), using only the sign of the past return and volatility-scaled positions. We found no discussion of costs in the part we read.

### Evidence against

- **Trend may not be predictability.** [Huang et al.](https://core.ac.uk/download/287750773.pdf) test 55 assets (1985 to 2015). The pooled t-statistic of 4.34 falls short of bootstrapped 5% critical values (4.83 and 12.53), and a rule using only historical mean returns performs about the same. This makes volatility-targeted buy-and-hold an essential baseline.
- **Shorts look poor.** In Han, Kang and Ryu, nearly all short-only time-series portfolios lose money even before costs, and [most cross-sectional short-only portfolios are liquidated](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf).
- **Results depend on the sample.** [Grobys and Sapkota](https://ideas.repec.org/a/eee/ecolet/v180y2019icp6-10.html) find no significant momentum in 143 cryptocurrencies, 2014 to 2018 (abstract only).
- **Crashes.** [Daniel and Moskowitz](https://www.nber.org/papers/w20439) find momentum losses cluster in "panic" states, after declines, in high volatility and during rebounds (abstract only; cross-sectional).
- **Decay.** Across published equity predictors, returns are ["26% lower out-of-sample and 58% lower post-publication"](https://www.gwern.net/doc/economics/2016-mclean.pdf). Applying this to crypto is our inference.
- **Treat headline backtests with care.** [AdaptiveTrend](https://arxiv.org/pdf/2602.11708) reports Sharpe 2.41 net of 4 bps on 150+ perpetuals. It re-optimizes monthly, does not mention survivorship, and gives inconsistent test periods (to 2024 in one section, October 2025 in another).

## 4. Candidate specification (ours)

All numbers are **untested starting points**, fixed before the first run.

**Data.** Daily candles covering 00:00 to 24:00 UTC. `C[t]` is the close of day `t`; `r[t] = ln(C[t] / C[t-1])`.

**Volatility.** `v[t]` is the EWMA standard deviation of `r`, half-life 30 days, using data through `t`.

**Signal.** For lookbacks `L` in {14, 28, 56, 112} days:

```text
z[L,t] = clip( ln(C[t] / C[t-L]) / (v[t] * sqrt(L)), -2.5, 2.5 )
S[t]   = mean of z[L,t] over all L
```

**Edges.** Per asset, from `|S|` over the previous 730 days ending at `t-1` (minimum 365 values):

```text
e1[t] = 40th percentile of |S|
e2[t] = 80th percentile of |S|
```

Using `|S|` keeps the sign meaningful. Plain quantiles of `S` could label a falling asset "strong up" after a long bear market.

| Bucket | Condition | Long/flat multiplier (primary) | Long/short multiplier (variant) |
|---|---|---|---|
| 0 strong down | `S < -e2` | 0 | -1 |
| 1 down | `-e2 <= S < -e1` | 0 | -0.5 |
| 2 neutral | `-e1 <= S < e1` | 0.25 | 0 |
| 3 up | `e1 <= S < e2` | 0.75 | 0.5 |
| 4 strong up | `S >= e2` | 1 | 1 |

**Hysteresis.** With buffer `h = 0.10` in units of `S`; `bucket(x)` applies the table above:

```text
up   = bucket(S - h)
down = bucket(S + h)
if up > previous:     current = up
elif down < previous: current = down
else:                 current = previous
```

The first valid day uses `bucket(S)`. Multi-bucket jumps are allowed, so a sharp fall exits in one step.

**Sizing.** For `N` eligible assets and a 40% annualized volatility target per asset:

```text
weight = multiplier / N * min(1, 0.40 / (v[t] * sqrt(365)))
```

There is no leverage. Trade only when the bucket changes or the weight is at least 20% away from target, relative to target. A zero target always closes the position.

**Timing.** Compute after the 00:00 UTC close, using closed candles only. Assume fills at the 00:05 to 00:35 UTC volume-weighted price, never at the signal close. Repeat with a full one-day delay as a stress test. Test 4h cadence only if daily passes.

**Direction.** Long/flat is primary because the short-side evidence is weak. It also works on spot, with no funding or liquidation.

## 5. Backtest plan (ours)

**Baselines.** Same universe, dates, volatility sizing, timing and costs, except raw buy-and-hold:

1. Buy-and-hold, equal weight.
2. Volatility-targeted buy-and-hold.
3. Sign rule: multiplier 1 if `S > 0`, else 0.
4. Continuous rule: multiplier `clip(S / e2, 0, 1)`.

**Pre-registered variants (five in total):** primary; fixed edges `e1 = 0.5, e2 = 1.25`; three buckets (merge 0 with 1, and 3 with 4 at multiplier 1); no hysteresis; long/short on perpetuals. Any later variant raises the count. Report the [Deflated Sharpe Ratio](https://papers.ssrn.com/abstract=2460551), which corrects for multiple testing and non-normal returns.

**Data split.** Development through 2023-12-31; holdout from 2024-01-01, opened once. The crypto studies in the bucket table end by August 2023, so they did not see this holdout. AdaptiveTrend did, and the end date of Zarattini et al. is unverified. Edges and volatility roll forward daily; if any parameter is ever fitted, refit yearly on past data and score only the following year.

**Universe.** Start with BTC and ETH. Then use the top 20 by trailing 30-day volume, chosen monthly at each date, including coins later delisted. A list built from today's top coins is invalid.

**Costs.** Charge fee plus half-spread plus slippage on every fill. Run 10, 20 and 40 bps per side. For perpetuals, apply each historical funding payment while the position is open.

**Metrics.** Net CAGR, Sharpe, Sortino, maximum drawdown, Calmar, turnover, cost drag, time invested, and results by year and by asset. Also report next-period return per bucket with block-bootstrap intervals.

**Kill criteria.** Drop bucketing if any of these holds at 20 bps per side:

- Net holdout Sharpe is not above *both* the sign and continuous rules.
- Net holdout Sharpe is not above volatility-targeted buy-and-hold, unless maximum drawdown is at least 25% smaller.
- Holdout return is negative, or the one-day delay removes more than half of the Sharpe.
- One asset or one calendar year supplies more than 70% of total profit.
- In development data, buckets 3 and 4 together do not outperform buckets 0 to 2.
- Moving `h`, `e1` or `e2` by 25% flips the comparison with baselines. These are robustness checks, never a way to select parameters.

**Limited statistical power.** A three-year holdout gives an annual Sharpe standard error of about `1 / sqrt(3) = 0.58`. Small wins over baselines will not be conclusive, so report paired bootstrap intervals and prefer the simpler rule in a near tie.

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

- Keep the strategy a pure module: closed candles, previous bucket and config in; bucket, target weight and reason out. Backtest and live bot share it.
- A daily or 4h cadence suits a Workers cron, which [runs on UTC](https://developers.cloudflare.com/workers/configuration/cron-triggers/), or a Durable Object alarm. Trigger a few minutes after the close and check that the candle is final.
- Alarms have ["guaranteed at-least-once execution"](https://developers.cloudflare.com/durable-objects/api/alarms), so a run can repeat. Key each run by strategy version, asset and candle open time. Use deterministic client order IDs, and reconcile actual positions before sending the difference to target.
- Persist the previous bucket, because hysteresis depends on it.

## 8. Open questions for the owner

1. Does "trend bucket" match our working meaning, or did it come from a specific video, post or product?
2. Spot long/flat only, or perpetuals with shorts?
3. Which exchange and account fee tier?
4. BTC and ETH only, or a wider universe? Is there a source for delisted-coin history?
5. What capital, maximum drawdown and volatility target are acceptable?
6. Is the goal to beat buy-and-hold on return, or to reduce drawdown?

## Sources

Papers were read through a page-extraction tool, not line by line. "Partial" means part of the text was not returned.

| Source | Access |
|---|---|
| [Liu and Tsyvinski, Risks and Returns of Cryptocurrency (NBER w24877)](https://www.nber.org/system/files/working_papers/w24877/w24877.pdf) | Full text, partial; working paper, not the 2021 journal version |
| [Liu, Tsyvinski and Wu, Common Risk Factors in Cryptocurrency (NBER w25882)](https://www.nber.org/papers/w25882.pdf) | Full text; working paper |
| [Han, Kang and Ryu, Time-Series and Cross-Sectional Momentum in the Cryptocurrency Market](https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf) | Full text, partial |
| [A Trend Factor for the Cross Section of Cryptocurrency Returns (JFQA)](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0022109024000747) | Full text |
| [Zarattini, Pagani and Barbon, Catching Crypto Trends](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5209907) | Abstract |
| [Bui and Nguyen, AdaptiveTrend (arXiv 2602.11708)](https://arxiv.org/pdf/2602.11708) | Full text |
| [Grobys and Sapkota, Cryptocurrencies and Momentum](https://ideas.repec.org/a/eee/ecolet/v180y2019icp6-10.html) | Abstract |
| [Moskowitz, Ooi and Pedersen, Time Series Momentum](https://fairmodel.econ.yale.edu/ec439/jpde.pdf) | Full text, partial |
| [Baltas and Kosowski, Demystifying Time-Series Momentum Strategies](https://spiral.imperial.ac.uk/bitstream/10044/1/41472/4/SSRN-id2140091.pdf) | Full text, partial |
| [Huang, Li, Wang and Zhou, Time Series Momentum: Is It There?](https://core.ac.uk/download/287750773.pdf) | Full text |
| [Schmidhuber, Trends, Reversion, and Critical Phenomena in Financial Markets](https://arxiv.org/pdf/2006.07847) | Full text |
| [Daniel and Moskowitz, Momentum Crashes (NBER w20439)](https://www.nber.org/papers/w20439) | Abstract |
| [McLean and Pontiff, Does Academic Research Destroy Stock Return Predictability?](https://www.gwern.net/doc/economics/2016-mclean.pdf) | Abstract, from hosted PDF |
| [Bailey and López de Prado, The Deflated Sharpe Ratio](https://papers.ssrn.com/abstract=2460551) | Abstract |
| [Robot Wealth, Trading Signals in High Definition](https://robotwealth.com/trading-signals-in-high-definition/) | Full text; blog, used for terminology only |
| Binance, Bybit and Cloudflare documentation, linked inline | Full pages |

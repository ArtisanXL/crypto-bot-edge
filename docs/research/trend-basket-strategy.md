# Trend basket strategy

Research date: 2026-12-31. Items marked **(ours)** are inferences or design proposals, not findings from a source.

**Result.** The registered backtest ran on 2027-01-01. See [Trend basket backtest](trend-basket-backtest.md).

**Correction.** The first version of this note read "trend bucket" as sorting trend strength into discrete buckets. The owner meant a *trend basket*: one long-only trend rule applied to a basket of coins. This version replaces the specification, baselines and backtest plan.

## 1. Answer

- **What it is.** A long-only breakout strategy over a basket of liquid coins. Each coin is held by several Donchian channel models with lookbacks from 5 to 360 days. A model buys at a new closing high and leaves on a trailing stop. Volatile coins get less money.
- **Source.** [Zarattini, Pagani and Barbon, "Catching Crypto Trends"](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf).
- **Does evidence support it?** Better than for the bucket reading. The paper reports a net Sharpe of 1.57 and an 11% maximum drawdown for 20 coins, 2015 to March 2025. This is one historical study by the authors who designed the rule, and it includes crypto's strongest early years.
- **Recommendation (ours).** Reproduce it on 12 coins, reselected monthly, with the code committed to this repository. Paper trade only if it passes the criteria in section 5. Live trading is out of scope.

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

Rules follow the paper. Deviations are **ours** and untested. The owner accepted this specification on 2026-12-31. The rules are implemented in `packages/core/src/strategies/trend-basket.ts`. No trading account uses them yet.

**Market.** Spot only, long only, no leverage. Idle cash stays in USDT and earns nothing.

**Data.** Daily candles, 00:00 to 24:00 UTC. `C[t]` is the close of day `t`. `v[t]` is the 90-day standard deviation of daily returns times `sqrt(365)`.

**Per coin and lookback `n`:**

```text
upper[t] = max(C[t-n+1 .. t])
lower[t] = min(C[t-n+1 .. t])
mid[t]   = (upper[t] + lower[t]) / 2

if flat and C[t] > max(C[t-n+1 .. t-1]):  long, stop[t] = mid[t]
if long and C[t] < stop[t-1]:  flat
if long and still held:        stop[t] = max(stop[t-1], mid[t])
```

**Coin weight**, for `N` coins and 9 lookbacks:

```text
weight = (1 / N) * (number of long models / 9) * min(0.25 / v[t], 1)
```

| Deviation from the paper | Reason |
|---|---|
| Entry strictly above earlier closes, not at or above | They differ only on an exact tie, where a flat price could trigger a buy |
| Size cap of 100% instead of 200% | No leverage, so it runs on spot |
| 12 coins instead of 20 | The owner's proposal; fewer small orders |
| No gold-backed tokens | The owner's decision; the paper names only stablecoins and wrapped tokens |

**Universe.** Reselect on the first day of each UTC month, using only data from before that day ([ADR 0006](../adr/0006-reselect-the-trend-basket-universe-monthly.md)):

- Eligible: a USDT spot pair listed for at least 365 days, with a median daily volume above $2M over 30 days. Exclude stablecoins, wrapped tokens, leveraged tokens and gold-backed tokens such as PAXG. The last group is the owner's decision: they follow gold, not a crypto trend.
- Take the top 12 by that median volume. With fewer than 12, the unused shares stay in cash; `N` is always 12.
- Sell a coin that leaves the universe at once, even if its trend continues.

**Resizing.** Trade when a model enters or exits, or when the weight is more than 20% away from target. A zero target always closes the position. For this strategy, the exchange minimum order replaces the engine's floor of 1% of equity; smaller changes accumulate until they reach it. A model change that was blocked or expired stays pending until it is traded.

**Cold start.** Rebuild every model from past candles, as if the strategy had always been running, and join trends that are already under way. The same path restores lost state.

**Missing candles.** Freeze only the affected coin: no opening orders, keep its position, send an alert. The other coins decide as usual. An older gap of up to seven days is bridged with the last available closes. After a longer one the coin starts a new history, so its models are flat until their windows are full again, and it gets no weight until 90 daily returns exist. Buys in other coins continue while held coins without a fresh quote are at most 20% of equity.

**Drawdown limit.** When equity falls 20% below its peak, engage the kill switch. Strategy exits continue. Only the owner releases it, and the peak then restarts from current equity.

**Timing.** Compute after the 00:00 UTC close from closed candles only. Assume fills at the 00:05 to 00:35 UTC volume-weighted price, never at the signal close. Repeat with a one-day delay as a stress test.

**Order size.** With capital `K`, one model on one coin is worth at most `K / 108`. For 1,000 USDT, the design size and the starting cash in paper, that is 9.26 USDT before volatility scaling and about 3.30 USDT at 70% volatility. Combine all models of a coin into one net order, and skip orders below the exchange minimum. Report how many changes the minimum order delays.

**Protective stop.** Not part of the backtest or paper. It is a precondition for live trading: one stop per coin on the exchange, below the lowest active model stop. The strategy itself exits on the daily close.

## 5. Backtest plan (ours)

The values that decide the outcome, and the list of known delisted pairs, are fixed in the [run registration](../../apps/backtest/registrations/trend-basket.json). They may not change after the first run on real data.

**Baselines.** Same coins, dates, timing and costs:

1. Buy and hold Bitcoin.
2. Buy and hold the equal-weight basket.
3. The basket with volatility sizing but no trend filter.
4. A single 20-day entry model, to test whether nine lookbacks help.
5. Random timing: the same holding periods placed on random dates, 1,000 draws. Shift all coins together, because independent shifts understate how much they move as one.

**Pre-registered variants (three in total):**

1. Primary: section 4 as written. It alone decides the outcome.
2. Lookbacks of 20 days and longer only.
3. A fixed universe: the 12 largest eligible coins on 2021-01-01.

Variants 2 and 3 are for information. Any later variant raises the count. Earlier strategies the owner tested before this one count too. Report the [Deflated Sharpe Ratio](https://papers.ssrn.com/abstract=2460551), which corrects for multiple testing and non-normal returns.

**Data split.** There is no clean historical holdout. The paper covers data to 19 March 2025, and the owner's earlier test covered the years up to the end of 2026. Report 2021 to March 2025 and April 2025 onward separately; only the second period is after the paper's sample. Paper trading from now on is the only fully unseen test.

**Data.** Daily candles from the [Binance public archive](https://github.com/binance/binance-public-data/), starting early enough to warm up the 360-day model before 2021-01-01. The bot is planned for OKX, so prices and volume ranks are an approximation. Before the first run, check a committed list of known delisted pairs against the archive. If any is missing, the result cannot be a pass, only inconclusive. Download outside CI and record a checksum of the data.

**Delisted coins.** A coin without prices cannot be sold. When its eighth consecutive daily candle is missing, settle it 10% below its last price. The 10% is an assumption, not a measurement.

**Costs.** Charge fee plus half-spread plus slippage on every fill. Run 10, 20 and 40 bps per side. Spot has no funding.

**Metrics.** Net CAGR, Sharpe, Sortino, maximum drawdown, Calmar, turnover, cost drag, time invested, and results by year and by asset.

**Kill criteria.** Do not move to paper trading if any of these holds for the primary variant at 20 bps per side:

- Maximum drawdown is 20% or more.
- Net Sharpe is not above the volatility-sized basket without a trend filter.
- The strategy beats fewer than 95% of the random-timing draws over the full period.
- Net return after March 2025 is worse than the volatility-sized basket *and* drawdown is not smaller.
- One coin supplies more than half of total profit.
- A one-day delay removes more than half of the Sharpe.

**Paper trading.** If no kill criterion holds, run paper for at least 90 days. Judge it by agreement with a backtest over the same days, not by profit, because 90 days cannot prove an edge.

**Limited statistical power.** Twelve coins move together, so they are far fewer than twelve independent tests. Report block-bootstrap intervals. Expect long losing stretches: trend rules earn most of their profit in a few periods.

## 6. Costs and data

Examples only. OKX is the first exchange; its spot fee and minimum orders still need checking. Checked 2026-12-31.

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

## 8. Checks

**Delisted pairs in the Binance archive: passed on 2026-12-31.** All 13 pairs in the run registration are present from 2021-01-01, or from their later first trading day, to exactly the announced last trading day. None has a day without trades in between. The old LUNA ends on 2022-05-13, before its ticker was reused. Repeat the check with `pnpm --filter @crypto-bot-edge/backtest check-archive`.

This samples known delistings. It does not prove that every delisted pair is in the archive.

**Dataset of the registered run: signed off on 2027-01-01.** The [dataset record](../../apps/backtest/registrations/trend-basket-dataset.json) holds its hash and the review. It covers 804 pairs, and the monthly rule selected 66 coins at least once. None of them is on the exclusion list or belongs there. All 13 registered delisted pairs are present.

- Of 95 daily closes that moved by more than a factor of three, 67 are real. The other 28 are changes of the token unit, such as redenominations and reverse splits. They are not corrected, because none is in a coin that was ever selected.
- For 29 of the 95, a published source backs the verdict. The others rest on the candles around the move.
- The downloader restored five base volumes of BTTUSDT from early 2019 that had overflowed in the archive. No price was changed.
- On 30 single days a selected coin has no trades from 00:05 to 00:35 UTC, so the backtest treats it as halted. On 24 of them the coin was listed later that day.

**Still open:** the OKX spot fee tier and the minimum order sizes for the selected coins.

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

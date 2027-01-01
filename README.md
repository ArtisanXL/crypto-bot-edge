# Crypto Bot Edge

[![CodeQL](https://github.com/ArtisanXL/crypto-bot-edge/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/ArtisanXL/crypto-bot-edge/actions/workflows/codeql.yml)

A crypto trading bot for Cloudflare Workers. Strategies say which portfolio they want to hold, and one shared engine turns that into risk-checked orders, with the same code in backtests and in paper trading.

> [!IMPORTANT]
> This is an early version. It trades simulated funds on made-up prices. A second account reads real OKX prices, but does not trade yet. There is no live mode.

## How it works

1. A **strategy** looks at closed candles and returns target weights, such as 15% BTC and 15% ETH. It never creates orders.
2. The **engine** compares those targets with the actual positions and plans the trades that close the gap.
3. The **risk layer** checks every order immediately before it is submitted.
4. The **exchange** fills the order. Today that is a simulator with fees and slippage.

On Cloudflare, each trading account is one Durable Object that owns its orders, positions, and risk state. It checks its equity every 5 minutes and decides once per closed candle. A cron trigger runs every 15 minutes and restarts any account that has stopped.

Two accounts are configured in `apps/bot/src/accounts.ts`:

| Account | Prices | What it does |
|---|---|---|
| `paper-demo` | Made up | Holds fixed weights of three coins with 10,000 simulated USDT |
| `paper-trend-basket` | OKX spot, public data only | Waits. It will run the trend basket with 1,000 simulated USDT, but has no start day yet, so it makes no decision and no order. Until then it measures how old OKX's prices are and how often OKX refuses a request. |

## Quick start

You need Node.js 22.19 or later in the 22 line, 24.11 or later in the 24 line, or any version from 26 on, and [pnpm](https://pnpm.io/installation). You do not need an exchange or Cloudflare account.

```sh
git clone https://github.com/ArtisanXL/crypto-bot-edge.git
cd crypto-bot-edge
pnpm install
pnpm backtest
```

The backtest runs the trend basket on a small file of made-up prices and prints a JSON report, so the numbers show that the engine works and say nothing about real markets. The report ends in a [verdict](#verdict). Real prices are accepted only in the [registered run](#run-on-real-prices).

The starting cash, costs and order minimum come from the [run registration](apps/backtest/registrations/trend-basket.json). `runs` holds the primary variant: one run for each cost of 10, 20 and 40 bps per side, and one at 20 bps in which every target is one day late, exits and reselections included. The daily loss limit is on. The drawdown limit is off, and `drawdownLimitHitAt` records its first breach. That needs two readings in a row, so it can be empty although one reading made `maxDrawdown` reach 20%. Each run has these results:

| Field | Meaning |
|---|---|
| `netReturn`, `cagr`, `sharpe`, `sortino`, `calmar` | After all costs. Ratios use daily returns, a risk-free rate of 0 and 365 days per year. |
| `maxDrawdown` | Largest fall from a peak, read at 00:35 and 23:59 UTC |
| `pessimisticDrawdown` | The same, but also with all positions at their daily low at once |
| `turnover`, `costDrag` | Traded value, and fees plus spread and slippage, per year as fractions of average equity |
| `tradeCount`, `timeInvested`, `averageExposure` | Filled orders, share of days that end with a position, and average share of equity in positions |
| `blockedOrders`, `rejectedOrders` | Orders that the risk layer refused or held back until they were outdated, and orders refused by the simulated exchange |
| `changesDelayedByMinimum` | Changes in the number of long models that had to wait for the order minimum. A wait counts once per coin, however many days it lasts. |
| `frozenDays`, `haltedDays` | Days without the newest candle, and days without a possible trade, summed over coins |
| `byYear`, `byInstrument`, `recent` | Results by year, by coin, and from 2025-04-01. Each year and `recent` start with their own equity and peak. |

`informationalRuns` holds three more runs at 20 bps. Each differs from the primary in one setting, shown in `lookbacks`, `fixedUniverse` and `orderMinimum`, and none of them affects the outcome:

| `variant` | Difference |
|---|---|
| `long-lookbacks` | Only the seven lookbacks of 20 days and longer. Each long model is worth a seventh of the coin's share instead of a ninth. |
| `fixed-universe` | The 12 largest eligible coins at the start of the first month, chosen by the monthly rule and never reselected. For the registered period that is 2021-01-01. |
| `no-order-minimum` | No smallest order value. The lot size still applies. |

`variantsTried` is 3: the primary, the long lookbacks and the fixed universe. Costs, the delay and the order minimum are not strategy rules, so they do not count.

`baselines` holds four other strategies to compare the primary with, at 20 bps and with the same fills and order minimum. The daily loss limit is off for them, and like in every backtest the drawdown limit is only recorded. They do not count as variants.

| `baseline` | What it holds |
|---|---|
| `hold-bitcoin` | Bitcoin, bought once |
| `hold-basket` | The coins of the first month, bought once in equal parts and never resized. A settled coin leaves cash. With fewer than 12 eligible coins, the parts are larger. A coin that is halted on the first day is bought later, and may then be adjusted again. |
| `volatility-basket` | The primary without its trend filter: the same monthly universe, volatility sizing and drift band, but always fully long |
| `single-model` | The primary with only its 20-day lookback |

`randomTiming` tells timing apart from exposure. It moves the daily long shares and costs of the primary at 20 bps by one common number of days for all coins, 1,000 times, and counts the versions with a lower Sharpe ratio. Days that move past the end start over at the beginning. Every day keeps the coins that were selected then, with their own volatility and prices. A coin's place in the basket that stays empty for a while moves with its last long share, so a gap in the universe does not weaken the shifted versions.

| Field | Meaning |
|---|---|
| `draws`, `beaten` | Shifted versions, and how many of them the strategy beats. A tie does not count. |
| `simplifiedSharpe` | Of the strategy in the simplified simulator that also scores the shifted versions. It reaches its target weights every day from 00:35 to 00:35 UTC, without an order minimum, drift band or loss limit. It cannot trade a halted coin either, but one that leaves the universe while halted is dropped at its last price. |
| `engineSharpe`, `sharpeGap` | Of the same run in the engine, and simplified minus engine |

The versions are correlated, so the count is a fixed hurdle and not a significance test. `randomTiming` is `null` when the period is too short for 1,000 different shifts of at least 90 days in both directions, which takes 1,179 days. The made-up prices cover less than that.

`bootstrap` and `deflatedSharpe` show how much luck could explain the primary at 20 bps. Both are for information and never affect the outcome.

`bootstrap` puts the daily returns together again 1,000 times from random blocks of 20 consecutive days, so that days which move together stay together. A block that reaches the end of the period continues at its start. The primary and the `volatility-basket` baseline always use the same days. `sharpe` is the annualized Sharpe ratio of the primary, and `sharpeDifference` is that ratio minus the one of the baseline. Each shows the value `measured` in the run and the range from `low` to `high` that holds the middle 95% of the draws. It is `null` when a ratio is undefined, or when the period is not longer than one block.

`deflatedSharpe` compares the Sharpe ratio with the best one that several strategies without any edge would reach by luck, after [Bailey and López de Prado](https://papers.ssrn.com/abstract=2460551). It is `null` when the primary has no Sharpe ratio.

| Field | Meaning |
|---|---|
| `dailySharpe`, `dayCount`, `skewness`, `kurtosis` | Of the daily returns. The Sharpe ratio is not annualized here, and the kurtosis of a normal distribution is 3. |
| `observedVariance`, `usedVariance` | Variance of the daily Sharpe ratio across the variants in `variantsTried`, and the larger of that and `1/(dayCount - 1)` |
| `trials` | For 3, 10, 50 and 100 independent strategies tried (`count`), because the number of earlier ones is unknown: the annualized Sharpe ratio expected from luck alone (`luckySharpe`), and the confidence that the true one is above it (`probability`), which is the Deflated Sharpe Ratio. It treats days as independent. Variants of one strategy are not independent, so `variantsTried` is not a row of this table. |

### Verdict

`verdict` checks six criteria on the primary at 20 bps. Their thresholds are in the run registration and were fixed before the first run on real prices. All six must hold.

| `criterion` | Holds when |
|---|---|
| `drawdown` | `maxDrawdown` is below 20% |
| `volatility-basket-sharpe` | The Sharpe ratio is above that of the `volatility-basket` baseline |
| `random-timing` | At least 950 of the 1,000 shifted versions are beaten |
| `recent-period` | From 2025-04-01, the net return is at least that of the `volatility-basket` baseline, or the drawdown is smaller |
| `profit` | The total net profit is above zero, and no coin supplies more than half of it |
| `delay` | The Sharpe ratio is above zero, and the run with targets one day late keeps at least half of it |

Each criterion lists its `checks` with the `value`, the comparison `needed`, the `threshold` and whether it `holds`. `needs` says whether all checks or any one of them must hold. A value or threshold that is missing or not finite is shown as `null` and fails the criterion.

| `outcome` | Meaning |
|---|---|
| `pass` | All criteria hold. A reason to trade on paper, not a forecast of profit. |
| `fail` | At least one criterion fails |
| `inconclusive: survivorship bias` | All criteria hold, but the dataset lacks registered delisted pairs or they end more than a day early. `missingDelistedPairs` names them. |

The made-up prices contain no delisted pairs and are too short for random timing, so their outcome is always `fail` and says nothing about the strategy.

A coin without its newest daily candle, or without trades from 00:05 to 00:35 UTC, is halted: it cannot be traded and keeps its last price. When eight daily candles in a row are missing, the position is settled at 0.9 times the last price, less the fee. If it trades again later on a halted day, its close still values the position at 23:59 UTC.

## Download real prices

`pnpm --filter @crypto-bot-edge/backtest download` saves the daily spot candles of every USDT pair in the [Binance public archive](https://github.com/binance/binance-public-data), delisted ones included, as one dataset in `apps/backtest/data`. For every coin that the monthly rule ever selected in the backtest period, and for Bitcoin, it adds the 5-minute candles from 00:05 to 00:35 UTC, which set the fill prices. It checks every file against its published checksum and writes no dataset when a file is damaged or a candle makes no sense. Run it again to resume: finished files are not downloaded twice. A pair that misses more than 7 days, or whose ticker was reused for another coin, becomes two instruments. The archive has no tick and lot sizes, so they are estimated from the decimals of the prices and volumes. The files stay on your computer and are ignored by git.

The summary shows the SHA-256 of the dataset and what to review before any result is calculated: days without fill prices (`fillGaps`), base volumes that overflowed in the archive and were restored (`restoredVolumes`), and daily closes that moved by more than a factor of three (`extremeMoves`). It contains no strategy results.

## Run on real prices

`pnpm backtest --data data/dataset.json` runs the registered period on the downloaded dataset. The path is relative to `apps/backtest`. The run is refused unless all of these match the current commit:

- The working tree has no uncommitted changes, new files included.
- The registration is the committed one, and the period is the registered one.
- The SHA-256 of the dataset is the one in `apps/backtest/registrations/trend-basket-dataset.json`, which must be for the same registration and period. Until that file is committed, every real dataset is refused.

The registered run was made on 2027-01-01. [The result note](docs/research/trend-basket-backtest.md) has its outcome, the full report and the rules for a rerun.

## Run the Worker locally

1. Copy `apps/bot/.dev.vars.example` to `apps/bot/.dev.vars` and replace the value with a random token of at least 32 characters, for example from `openssl rand -hex 32`. Shorter tokens are refused.
2. Start the Worker with `pnpm dev`. It listens on `http://localhost:5173`.
3. Run the cron trigger once, because it does not fire by itself locally:

   ```sh
   curl -X POST "http://localhost:5173/cdn-cgi/local/explorer/api/local/scheduled?worker=crypto-bot-edge-paper" \
     -H "Content-Type: application/json" -d '{"cron":"*/15 * * * *"}'
   ```

4. Ask for the account's status:

   ```sh
   curl -H "Authorization: Bearer <your token>" http://localhost:5173/accounts/paper-demo/status
   ```

## HTTP API

Every request needs the header `Authorization: Bearer <API_TOKEN>`.

| Request | Effect |
|---|---|
| `GET /accounts` | List trading account ids |
| `GET /accounts/:id/status` | Equity, positions, risk state, latest cycle, recent orders. Reads only stored data, so it answers without market data. `lastPrices` shows the price behind each position, its time and its age, and `equity` uses these prices. It is `null` when a position has no last price. `marketData` names the source of the prices, and `isWaiting` is true for an account without a start day. `lastTick` and `dataQuality` are [described below](#data-quality). |
| `POST /accounts/:id/engage-kill-switch` | Block opening orders, and cancel open ones right afterwards. Answers as soon as the block is stored, also while the bot is busy. Positions stay open. |
| `POST /accounts/:id/release-kill-switch` | Allow opening orders again, once those from before the stop are canceled, and cancel what a flatten has not sold yet. After a drawdown stop, the peak starts again from the next equity reading. Skipped when a new stop arrives while the release waits for a running check. |
| `POST /accounts/:id/flatten` | Engage the kill switch and sell every position. Answers as soon as the request is stored, also without prices. Each coin is sold once it has a fresh price, over as many checks and days as that takes, until only amounts too small to sell are left. Meanwhile the status shows `killSwitch.flatten`, and daily decisions plan no order. Repeating the request changes nothing, and releasing the kill switch ends it. |

### Data quality

Every 5-minute check, called a tick, stores whether it was good: it finished without an error, and prices were fresh for at least 80% of the value of the holdings or, without holdings, for at least half of the coins that the account may hold. A price above `maxSpread` counts as not fresh here too. While there are no such coins yet, a loaded price list is enough. `lastTick` shows the newest tick, and `dataQuality` covers the ticks of the last 7 days:

| Field | Meaning |
|---|---|
| `since`, `tickCount`, `goodTickCount` | End of the oldest tick included, all ticks, and the good ones |
| `requests` | Requests `sent` to OKX, every retry included, those `refused` because of too many requests, and those that `failed` for another reason |
| `refusedShare` | Refused requests as a share of all, or `null` without a request |
| `quoteAges` | Age of the prices when they arrived, by OKX's own time, for the 50 coins with the largest volume of the last 24 hours that no exclusion list names. `staleShare` is the share that was older than `maxQuoteAgeMs`. Empty although ticks are good: OKX marks no coin as crypto, and no universe could be selected. |

The account that reads OKX also logs each tick as `tick-measured`. While OKX is down, its ticks fail, and the next one still follows 5 minutes after the last. Status and the kill switch keep answering at once. A release waits for the running tick, which can take about two minutes then.

## Risk limits

Trading accounts and their limits are configured in `apps/bot/src/accounts.ts`. An account that sets nothing gets these defaults:

| Setting | Default | Meaning |
|---|---|---|
| `maxPositionWeight` | 20% | Largest position in one instrument, as a share of equity |
| `maxGrossExposure` | 100% | Largest sum of all positions, so no leverage |
| `maxDailyLoss` | 3% | Fall in equity since the start of the UTC day that blocks opening orders until the next day |
| `maxDrawdown` | 20% | Fall in equity from its peak that engages the kill switch until the owner releases it. A higher value is refused. |
| `maxQuoteAgeMs` | 30 seconds | Oldest price that may back an opening order, or that any order fills at on paper |
| `maxSpread` | No limit | Largest gap between the buying and selling price, as a share of their middle. Above it, a price backs no opening order and values no position, but a sale still fills at it. |
| `maxUnpricedWeight` | 0% | Largest sum of positions without a fresh price, as a share of equity, before all opening orders stop |

An account with the trend basket strategy (`trend-basket`) must set `maxUnpricedWeight` to 20%, `minTradeWeight` to 0 and `driftBand` to 20%. Any other value, defaults included, is refused.

A position without a fresh price counts toward the limits at its last stored price, however old that price is. Without a stored price, it stops all opening orders. An order that opens a position always needs a fresh price of its own. With `maxSpread` set, a price above that spread counts as not fresh in all of these rules.

The drawdown limit needs two checks in a row at or below it, and the peak rises only to a level that two checks in a row reached, so one bad price changes neither. The peak does not rise while a position has no fresh price. The status shows the peak and whether the limit was hit. A backtest records the first breach as `drawdownLimitHitAt` and trades on.

A limit blocks only orders that open or enlarge a position. Orders that reduce one always pass, so a limit can never trap the account in a position. On paper they still wait for a fresh price, because nobody could trade at an old one.

## Deploy to Cloudflare

Always pass `--mode paper`. There is no live mode, and `--mode live` is refused.

```sh
pnpm deploy:dry-run
pnpm --filter @crypto-bot-edge/bot exec cf deploy --mode paper
```

The Worker is named `crypto-bot-edge-paper` and needs a Workers secret called `API_TOKEN` with at least 32 characters. Until it is set, the API refuses every request. A new trading account starts on the next cron run, within 15 minutes.

## Repository layout

| Path | Contents |
|---|---|
| `packages/core` | Strategy interface, trade planner, risk layer, account engine. No Cloudflare APIs. |
| `packages/exchanges` | Paper exchange, and market data from OKX, recordings and a synthetic source |
| `apps/bot` | The Worker: HTTP API, cron trigger, one Durable Object per trading account |
| `apps/backtest` | Local backtest command |
| `docs/adr` | Architecture decisions and their reasons |
| `docs/research` | Notes on [trading strategies](docs/research/strategies/README.md) |

Project terms are defined in [GLOSSARY.md](GLOSSARY.md).

## Commands

| Command | What it does |
|---|---|
| `pnpm check` | Check formatting, lint, and types |
| `pnpm format` | Fix formatting |
| `pnpm test` | Run all tests |
| `pnpm backtest` | Run a backtest. Options: `--data`, `--from`, `--days` |
| `pnpm dev` | Run the Worker locally |
| `pnpm deploy:dry-run` | Build and validate the Worker without uploading it |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, rules, and how to add a strategy. Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)

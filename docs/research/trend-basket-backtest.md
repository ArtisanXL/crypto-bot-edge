# Trend basket backtest: pass

All six registered criteria hold, so the registered outcome is **pass**. By the [spec](https://github.com/ArtisanXL/crypto-bot-edge/issues/13), the next step is a separate spec for paper trading. It is no reason to trade real money.

**A backtest is not a forecast.** It shows what fixed rules would have done on past prices. **Binance data only approximates OKX**, where the bot is meant to trade: prices, volume ranks, listings and order minimums differ.

## Result

Period 2021-01-01 to 2026-12-31, starting with 1,000 USDT, after all costs. Only the primary variant at 20 bps per side is judged. It ended with 1,336.80 USDT.

| Criterion | Measured | Needed | Result |
|---|---|---|---|
| Maximum drawdown | 15.9% | below 20% | holds |
| Sharpe ratio against the volatility-sized basket | 0.65 | above 0.32 | holds |
| Random-timing draws beaten | 983 of 1,000 | at least 950 | holds |
| From 2025-04-01, against the volatility-sized basket | return -1.2%, drawdown 8.6% | return at least -14.2%, or drawdown below 32.4% | holds |
| Net profit, and share of the largest coin (BNB) | 336.80 USDT, 27.9% | above 0, at most 50% | holds |
| Sharpe ratio with every target one day late | 0.63 | at least 0.32, and the undelayed one above 0 | holds |

All 13 registered delisted pairs are in the dataset, so the result is not limited by survivorship bias in the registered sense.

## How strong the pass is

- **The edge over chance is not established.** The 95% bootstrap interval of the Sharpe ratio is -0.24 to 1.58, and that of its lead over the volatility-sized basket is -0.16 to 0.83. Both include zero. The Deflated Sharpe probability is 77% if 3 strategies were tried in total, 51% for 10, 25% for 50 and 17% for 100. The random-timing draws are correlated, so 983 of 1,000 is no significance level either.
- **Most of the period is not unseen data.** The published rule was designed on data up to March 2025, and an earlier test by the owner covers the whole period. Only the part from 2025-04-01 is new to the rule's authors.
- **It has lost money on that newer part.** The net return was 35.3% up to 2025-03-31 and -1.2% after it. The recent-period criterion holds because the comparison basket lost more and fell further.
- **Returns are small.** The strategy grew 5.0% a year, with 10% of equity invested on average. Holding Bitcoin returned 70.4% in total against 33.7%, with a maximum drawdown of 76.4%. Holding the first month's 12 coins returned 182.1%, with a drawdown of 79.8%.
- **The account is small for the rules.** The 5 USDT order minimum delayed 2,294 changes. Without a minimum the result is similar.
- **It is weaker than the published study**, which reports a Sharpe ratio of 1.57 for 20 coins from 2015 to March 2025, at 10 bps and with larger positions allowed. At 10 bps this run reaches 0.70.
- The fixed universe and the single 20-day model did clearly better, and the long lookbacks slightly. None was the registered choice, so picking one now would be tuning on the result.

| Year | Net return | Sharpe | Maximum drawdown |
|---|---|---|---|
| 2021 | 20.0% | 1.79 | 4.7% |
| 2022 | -7.5% | -1.90 | 7.7% |
| 2023 | 11.9% | 1.34 | 8.8% |
| 2024 | 12.3% | 1.21 | 9.9% |
| 2025 | -1.6% | -0.21 | 5.3% |
| 2026 | -2.6% | -0.44 | 5.4% |

## All runs in the report

| Run | Net return | CAGR | Sharpe | Maximum drawdown | Trades | Average exposure | Net return from 2025-04-01 |
|---|---|---|---|---|---|---|---|
| Primary, 10 bps | 36.8% | 5.4% | 0.70 | 15.5% | 2,973 | 10.0% | -0.2% |
| Primary, 20 bps (**judged**) | 33.7% | 5.0% | 0.65 | 15.9% | 2,951 | 10.0% | -1.2% |
| Primary, 40 bps | 28.9% | 4.3% | 0.57 | 16.8% | 2,890 | 10.1% | -2.8% |
| Primary, 20 bps, one day late | 32.5% | 4.8% | 0.63 | 16.0% | 3,187 | 9.9% | -2.1% |
| `long-lookbacks` | 34.5% | 5.1% | 0.66 | 16.0% | 1,443 | 9.3% | -0.5% |
| `fixed-universe` | 57.4% | 7.8% | 0.90 | 12.9% | 3,820 | 10.7% | -0.7% |
| `no-order-minimum` | 32.0% | 4.7% | 0.64 | 16.0% | 7,639 | 9.8% | -1.5% |
| `hold-bitcoin` | 70.4% | 9.3% | 0.44 | 76.4% | 1 | 99.5% | -40.1% |
| `hold-basket` | 182.1% | 18.9% | 0.60 | 79.8% | 12 | 99.6% | -32.0% |
| `volatility-basket` | 29.0% | 4.3% | 0.32 | 35.1% | 1,074 | 29.7% | -14.2% |
| `single-model` | 59.8% | 8.1% | 0.90 | 12.0% | 1,428 | 10.1% | 6.8% |

Three variants of the strategy rules were tried: the primary, `long-lookbacks` and `fixed-universe`. The [README](../../README.md#quick-start) explains every run and field.

## Run log

Every run on real data is listed here, failed ones included. Real data was refused by the code until commit `723c835`, which recorded the signed-off dataset.

| Run | Start (UTC) | End (UTC) | Exit code | Outcome |
|---|---|---|---|---|
| 1 | 2027-01-01 10:14:37 | 2027-01-01 10:17:57 | 0 | pass |
| 2 | 2027-01-01 10:14:37 | 2027-01-01 10:17:56 | 0 | pass |

Both runs used the same inputs, and their outputs are identical byte for byte:

| Input | Value |
|---|---|
| Command | `pnpm backtest --data data/dataset.json` |
| Code | `d0b46dc08016634449706384e697929f0cb735ea`, without uncommitted changes |
| Dataset SHA-256 | `063281c35418f89a7b584b236d8de3e677eb204e9951750d8104367f6e9725f4`, as in the [dataset record](../../apps/backtest/registrations/trend-basket-dataset.json) |
| Registration | [`trend-basket`](../../apps/backtest/registrations/trend-basket.json), seed 1 |
| Runtime | Node.js 22.24.0 on Linux |
| Report SHA-256 | `ded97e7346d5d55d9d82fd95d6a2e448d9fa1fe0e6750a61b4b9e9a4cc5a328a`, from the first `{` to the final line break |

## Rules for a rerun

- No criterion, list or parameter may change after run 1.
- A rerun needs a bug fix with its own failing test. Add it to the run log with its reason, and keep the result above in this note.

## Full report

<details>
<summary>JSON report of both runs</summary>

```json
{
  "data": {
    "kind": "archive",
    "source": "Binance public archive, daily spot candles of all USDT pairs up to 2026-12-31, and 5-minute candles from 00:05 to 00:35 UTC since 2021-01-01 for coins that were ever selected",
    "sha256": "063281c35418f89a7b584b236d8de3e677eb204e9951750d8104367f6e9725f4"
  },
  "codeVersion": "d0b46dc08016634449706384e697929f0cb735ea",
  "registration": "trend-basket",
  "period": {
    "firstDay": "2021-01-01",
    "lastDay": "2026-12-31"
  },
  "seed": 1,
  "orderMinimum": "5",
  "variantsTried": 3,
  "drawdownLimitEnforced": false,
  "runs": [
    {
      "variant": "primary",
      "lookbacks": [
        5,
        10,
        20,
        30,
        60,
        90,
        150,
        250,
        360
      ],
      "fixedUniverse": null,
      "orderMinimum": "5",
      "costPerSide": 0.001,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "strategy": {
          "kind": "trend-basket"
        },
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "0.03",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.3677723730279099,
        "cagr": 0.053558426086333544,
        "sharpe": 0.6988424899554282,
        "sortino": 1.015809791211218,
        "calmar": 0.34660302898753953,
        "maxDrawdown": 0.1545238258384031,
        "pessimisticDrawdown": 0.15501044848131237,
        "turnover": 3.5159726278479635,
        "costDrag": 0.0035972040758287123,
        "tradeCount": 2973,
        "timeInvested": 0.9511638521223186,
        "averageExposure": 0.09976243446042798,
        "fees": "26.53",
        "finalEquity": "1367.77",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 2294,
        "frozenDays": 7,
        "haltedDays": 25,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.20109762870455006,
            "cagr": 0.20109762870455006,
            "sharpe": 1.8007620844132661,
            "sortino": 2.614419878368432,
            "calmar": 4.3154955387650435,
            "maxDrawdown": 0.04659896572667938,
            "pessimisticDrawdown": 0.05819446857923968,
            "turnover": 1.8280832868811152,
            "costDrag": 0.0018490392419038004,
            "tradeCount": 280,
            "timeInvested": 0.958904109589041,
            "averageExposure": 0.0873461225015008,
            "fees": "2.17"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.0742302418936932,
            "cagr": -0.0742302418936932,
            "sharpe": -1.8784061770433957,
            "sortino": -2.3388499518174157,
            "calmar": -0.9698643480765827,
            "maxDrawdown": 0.07653672602865057,
            "pessimisticDrawdown": 0.07682692819724153,
            "turnover": 1.776013430679649,
            "costDrag": 0.001814536586847443,
            "tradeCount": 268,
            "timeInvested": 0.852054794520548,
            "averageExposure": 0.04153015693334339,
            "fees": "2.04"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.12284565181461815,
            "cagr": 0.12284565181461815,
            "sharpe": 1.4036481339825613,
            "sortino": 2.147611502227721,
            "calmar": 1.472765227383712,
            "maxDrawdown": 0.08341156453893661,
            "pessimisticDrawdown": 0.08393911658659357,
            "turnover": 4.673860939354203,
            "costDrag": 0.004768433706520336,
            "tradeCount": 613,
            "timeInvested": 0.9972602739726028,
            "averageExposure": 0.13417791626852674,
            "fees": "5.24"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.13095874215883962,
            "cagr": 0.13057852671653136,
            "sharpe": 1.2793699489702832,
            "sortino": 1.9298613637301352,
            "calmar": 1.3588915164131852,
            "maxDrawdown": 0.09609194342547327,
            "pessimisticDrawdown": 0.09683661011926763,
            "turnover": 3.7402123957806626,
            "costDrag": 0.003831566305543792,
            "tradeCount": 556,
            "timeInvested": 1,
            "averageExposure": 0.13860958898090567,
            "fees": "4.90"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.012433177691163144,
            "cagr": -0.012433177691163144,
            "sharpe": -0.15076164834826572,
            "sortino": -0.20196872074401193,
            "calmar": -0.23776625430460976,
            "maxDrawdown": 0.05229159927478444,
            "pessimisticDrawdown": 0.05747454160777501,
            "turnover": 3.7097921565268828,
            "costDrag": 0.003760864431432318,
            "tradeCount": 555,
            "timeInvested": 0.9835616438356164,
            "averageExposure": 0.10828866716743943,
            "fees": "5.21"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.01915764045430246,
            "cagr": -0.01915764045430246,
            "sharpe": -0.3218957121127523,
            "sortino": -0.46455898306990046,
            "calmar": -0.36680285438555016,
            "maxDrawdown": 0.052228711486976796,
            "pessimisticDrawdown": 0.053013011773684594,
            "turnover": 5.0707062040238,
            "costDrag": 0.0052499175107892,
            "tradeCount": 701,
            "timeInvested": 0.915068493150685,
            "averageExposure": 0.088515724350522,
            "fees": "6.97"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "13.38726126",
            "fees": "1.19",
            "tradeCount": 139
          },
          "APT-USDT": {
            "netProfit": "6.68835065",
            "fees": "0.06",
            "tradeCount": 7
          },
          "ARB-USDT": {
            "netProfit": "-1.49464260",
            "fees": "0.05",
            "tradeCount": 6
          },
          "ATOM-USDT": {
            "netProfit": "0.35323113",
            "fees": "0.05",
            "tradeCount": 8
          },
          "AVAX-USDT": {
            "netProfit": "15.40009828",
            "fees": "0.58",
            "tradeCount": 69
          },
          "BCH-USDT": {
            "netProfit": "-0.20895713",
            "fees": "0.18",
            "tradeCount": 21
          },
          "BLZ-USDT": {
            "netProfit": "3.35433776",
            "fees": "0.04",
            "tradeCount": 5
          },
          "BNB-USDT": {
            "netProfit": "97.96018563",
            "fees": "3.86",
            "tradeCount": 401
          },
          "BONK-USDT": {
            "netProfit": "-0.57379024",
            "fees": "0.01",
            "tradeCount": 2
          },
          "BTC-USDT": {
            "netProfit": "46.83899200",
            "fees": "4.26",
            "tradeCount": 438
          },
          "BTT-USDT": {
            "netProfit": "-3.50219133",
            "fees": "0.01",
            "tradeCount": 1
          },
          "CFX-USDT": {
            "netProfit": "-1.71804260",
            "fees": "0.01",
            "tradeCount": 2
          },
          "CHZ-USDT": {
            "netProfit": "-4.19402161",
            "fees": "0.06",
            "tradeCount": 9
          },
          "COMP-USDT": {
            "netProfit": "-2.57486710",
            "fees": "0.02",
            "tradeCount": 2
          },
          "DOGE-USDT": {
            "netProfit": "11.32173973",
            "fees": "1.60",
            "tradeCount": 185
          },
          "DOT-USDT": {
            "netProfit": "-6.88435621",
            "fees": "0.13",
            "tradeCount": 19
          },
          "DYDX-USDT": {
            "netProfit": "-5.37685008",
            "fees": "0.06",
            "tradeCount": 7
          },
          "ENA-USDT": {
            "netProfit": "-7.17461363",
            "fees": "0.06",
            "tradeCount": 8
          },
          "ENJ-USDT": {
            "netProfit": "0.77490147",
            "fees": "0.02",
            "tradeCount": 3
          },
          "EOS-USDT": {
            "netProfit": "0.45465106",
            "fees": "0.09",
            "tradeCount": 13
          },
          "ETC-USDT": {
            "netProfit": "0.15749471",
            "fees": "0.04",
            "tradeCount": 6
          },
          "ETH-USDT": {
            "netProfit": "56.53026776",
            "fees": "2.58",
            "tradeCount": 302
          },
          "FET-USDT": {
            "netProfit": "-5.95662747",
            "fees": "0.06",
            "tradeCount": 7
          },
          "FIL-USDT": {
            "netProfit": "-1.87903309",
            "fees": "0.03",
            "tradeCount": 6
          },
          "FLOKI-USDT": {
            "netProfit": "-5.94897456",
            "fees": "0.07",
            "tradeCount": 10
          },
          "FTM-USDT": {
            "netProfit": "1.43482912",
            "fees": "0.10",
            "tradeCount": 15
          },
          "GALA-USDT": {
            "netProfit": "-0.24541209",
            "fees": "0.06",
            "tradeCount": 7
          },
          "HBAR-USDT": {
            "netProfit": "-1.79501474",
            "fees": "0.01",
            "tradeCount": 2
          },
          "INJ-USDT": {
            "netProfit": "-2.81165431",
            "fees": "0.10",
            "tradeCount": 11
          },
          "LINK-USDT": {
            "netProfit": "27.11556303",
            "fees": "0.77",
            "tradeCount": 93
          },
          "LTC-USDT": {
            "netProfit": "-7.52697402",
            "fees": "0.61",
            "tradeCount": 76
          },
          "LUNA-USDT": {
            "netProfit": "-4.80318590",
            "fees": "0.12",
            "tradeCount": 16
          },
          "MANA-USDT": {
            "netProfit": "-6.12058303",
            "fees": "0.01",
            "tradeCount": 1
          },
          "MASK-USDT": {
            "netProfit": "-4.75903362",
            "fees": "0.04",
            "tradeCount": 4
          },
          "MATIC-USDT": {
            "netProfit": "-3.56361543",
            "fees": "0.59",
            "tradeCount": 74
          },
          "NEAR-USDT": {
            "netProfit": "-18.48168316",
            "fees": "0.28",
            "tradeCount": 34
          },
          "ONE-USDT": {
            "netProfit": "-1.06998832",
            "fees": "0.01",
            "tradeCount": 2
          },
          "OP-USDT": {
            "netProfit": "-1.26564851",
            "fees": "0.10",
            "tradeCount": 13
          },
          "PEOPLE-USDT": {
            "netProfit": "-3.93292854",
            "fees": "0.01",
            "tradeCount": 2
          },
          "PEPE-USDT": {
            "netProfit": "-0.63003840",
            "fees": "0.28",
            "tradeCount": 41
          },
          "RNDR-USDT": {
            "netProfit": "4.36783663",
            "fees": "0.09",
            "tradeCount": 8
          },
          "RUNE-USDT": {
            "netProfit": "6.42547019",
            "fees": "0.20",
            "tradeCount": 21
          },
          "SAND-USDT": {
            "netProfit": "-4.54586135",
            "fees": "0.02",
            "tradeCount": 3
          },
          "SHIB-USDT": {
            "netProfit": "-1.87886638",
            "fees": "0.30",
            "tradeCount": 41
          },
          "SOL-USDT": {
            "netProfit": "50.93788493",
            "fees": "1.64",
            "tradeCount": 204
          },
          "SUI-USDT": {
            "netProfit": "12.65790838",
            "fees": "0.46",
            "tradeCount": 60
          },
          "TAO-USDT": {
            "netProfit": "-3.69723884",
            "fees": "0.08",
            "tradeCount": 11
          },
          "TFUEL-USDT": {
            "netProfit": "-2.20026807",
            "fees": "0.01",
            "tradeCount": 2
          },
          "THETA-USDT": {
            "netProfit": "-1.65189714",
            "fees": "0.04",
            "tradeCount": 4
          },
          "TON-USDT": {
            "netProfit": "-0.86312982",
            "fees": "0.02",
            "tradeCount": 4
          },
          "TRB-USDT": {
            "netProfit": "7.31412411",
            "fees": "0.03",
            "tradeCount": 4
          },
          "TRX-USDT": {
            "netProfit": "23.70539529",
            "fees": "2.89",
            "tradeCount": 217
          },
          "TWT-USDT": {
            "netProfit": "-0.89339802",
            "fees": "0.03",
            "tradeCount": 4
          },
          "UNI-USDT": {
            "netProfit": "12.01094611",
            "fees": "0.13",
            "tradeCount": 18
          },
          "VET-USDT": {
            "netProfit": "12.78770362",
            "fees": "0.07",
            "tradeCount": 9
          },
          "WIF-USDT": {
            "netProfit": "-1.61400690",
            "fees": "0.04",
            "tradeCount": 6
          },
          "WLD-USDT": {
            "netProfit": "2.72052548",
            "fees": "0.07",
            "tradeCount": 11
          },
          "XLM-USDT": {
            "netProfit": "6.19665940",
            "fees": "0.02",
            "tradeCount": 3
          },
          "XRP-USDT": {
            "netProfit": "48.59558478",
            "fees": "1.99",
            "tradeCount": 254
          },
          "ZEC-USDT": {
            "netProfit": "20.11782476",
            "fees": "0.17",
            "tradeCount": 22
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.0016281163814101385,
        "cagr": -0.0009288601689138032,
        "sharpe": 0.016034111352296647,
        "sortino": 0.02242797566322476,
        "calmar": -0.01148948092355553,
        "maxDrawdown": 0.08084439802754452,
        "pessimisticDrawdown": 0.08134983742455516,
        "turnover": 4.620750267064801,
        "costDrag": 0.004749780541597999,
        "tradeCount": 1136,
        "timeInvested": 0.9421875,
        "averageExposure": 0.10157886764745341,
        "fees": "11.24"
      }
    },
    {
      "variant": "primary",
      "lookbacks": [
        5,
        10,
        20,
        30,
        60,
        90,
        150,
        250,
        360
      ],
      "fixedUniverse": null,
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "strategy": {
          "kind": "trend-basket"
        },
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "0.03",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.3367972026058701,
        "cagr": 0.04954564691736785,
        "sharpe": 0.6483947672390787,
        "sortino": 0.9398192600814254,
        "calmar": 0.3106432604635095,
        "maxDrawdown": 0.15949371263822365,
        "pessimisticDrawdown": 0.16003645582212492,
        "turnover": 3.493346861897548,
        "costDrag": 0.0070620310395393664,
        "tradeCount": 2951,
        "timeInvested": 0.9507074395253309,
        "averageExposure": 0.10022352489907621,
        "fees": "26.13",
        "finalEquity": "1336.80",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 2294,
        "frozenDays": 7,
        "haltedDays": 25,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.19969692947627005,
            "cagr": 0.19969692947627005,
            "sharpe": 1.785524784321558,
            "sortino": 2.5914618003992897,
            "calmar": 4.273456202067648,
            "maxDrawdown": 0.04672960714553472,
            "pessimisticDrawdown": 0.0582094261071412,
            "turnover": 1.8192707122834924,
            "costDrag": 0.003659285635294096,
            "tradeCount": 277,
            "timeInvested": 0.958904109589041,
            "averageExposure": 0.08755143652290771,
            "fees": "2.16"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.0748984119924827,
            "cagr": -0.0748984119924827,
            "sharpe": -1.902746884926577,
            "sortino": -2.365548507781526,
            "calmar": -0.9704097836645353,
            "maxDrawdown": 0.07718225151198045,
            "pessimisticDrawdown": 0.07746760704759847,
            "turnover": 1.7429231667668539,
            "costDrag": 0.0035275423977646253,
            "tradeCount": 264,
            "timeInvested": 0.852054794520548,
            "averageExposure": 0.041454840900806506,
            "fees": "2.00"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.11861859016973053,
            "cagr": 0.11861859016973053,
            "sharpe": 1.3431769441790227,
            "sortino": 2.048947591342249,
            "calmar": 1.3542574292962082,
            "maxDrawdown": 0.08758939593292484,
            "pessimisticDrawdown": 0.08817857015294288,
            "turnover": 4.625681793131431,
            "costDrag": 0.009343333155229023,
            "tradeCount": 605,
            "timeInvested": 0.9945205479452055,
            "averageExposure": 0.1364793826455476,
            "fees": "5.17"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.1232978622354004,
            "cagr": 0.12294107578719182,
            "sharpe": 1.2085974234561456,
            "sortino": 1.8130419296818763,
            "calmar": 1.235597540853719,
            "maxDrawdown": 0.09949928817618672,
            "pessimisticDrawdown": 0.10023908618822565,
            "turnover": 3.749773864278249,
            "costDrag": 0.00757630689384277,
            "tradeCount": 556,
            "timeInvested": 1,
            "averageExposure": 0.1385717738224714,
            "fees": "4.86"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.016164936368285865,
            "cagr": -0.016164936368285865,
            "sharpe": -0.20665686358344035,
            "sortino": -0.2755939889317421,
            "calmar": -0.30720023260631535,
            "maxDrawdown": 0.052620195730781326,
            "pessimisticDrawdown": 0.06134688755448729,
            "turnover": 3.701409390393973,
            "costDrag": 0.00745128909727271,
            "tradeCount": 552,
            "timeInvested": 0.9835616438356164,
            "averageExposure": 0.10825632179587337,
            "fees": "5.12"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.02567175460987503,
            "cagr": -0.02567175460987503,
            "sharpe": -0.44104243814266664,
            "sortino": -0.6332213979395979,
            "calmar": -0.4759545573149544,
            "maxDrawdown": 0.05393740687073032,
            "pessimisticDrawdown": 0.0548573455525156,
            "turnover": 5.0567054486949,
            "costDrag": 0.010277796564732978,
            "tradeCount": 697,
            "timeInvested": 0.915068493150685,
            "averageExposure": 0.08892233001117025,
            "fees": "6.82"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "12.50759218",
            "fees": "1.20",
            "tradeCount": 141
          },
          "APT-USDT": {
            "netProfit": "6.55890273",
            "fees": "0.06",
            "tradeCount": 7
          },
          "ARB-USDT": {
            "netProfit": "-1.53667554",
            "fees": "0.05",
            "tradeCount": 6
          },
          "ATOM-USDT": {
            "netProfit": "0.30814008",
            "fees": "0.05",
            "tradeCount": 8
          },
          "AVAX-USDT": {
            "netProfit": "14.81659138",
            "fees": "0.58",
            "tradeCount": 69
          },
          "BCH-USDT": {
            "netProfit": "-0.34578337",
            "fees": "0.18",
            "tradeCount": 21
          },
          "BLZ-USDT": {
            "netProfit": "3.30075015",
            "fees": "0.04",
            "tradeCount": 5
          },
          "BNB-USDT": {
            "netProfit": "94.05566534",
            "fees": "3.80",
            "tradeCount": 398
          },
          "BONK-USDT": {
            "netProfit": "-0.57869358",
            "fees": "0.01",
            "tradeCount": 2
          },
          "BTC-USDT": {
            "netProfit": "42.34306344",
            "fees": "4.20",
            "tradeCount": 436
          },
          "BTT-USDT": {
            "netProfit": "-3.50759983",
            "fees": "0.01",
            "tradeCount": 1
          },
          "CFX-USDT": {
            "netProfit": "-1.72533326",
            "fees": "0.01",
            "tradeCount": 2
          },
          "CHZ-USDT": {
            "netProfit": "-4.25105334",
            "fees": "0.06",
            "tradeCount": 9
          },
          "COMP-USDT": {
            "netProfit": "-2.58058679",
            "fees": "0.02",
            "tradeCount": 2
          },
          "DOGE-USDT": {
            "netProfit": "9.20796193",
            "fees": "1.58",
            "tradeCount": 184
          },
          "DOT-USDT": {
            "netProfit": "-7.00771385",
            "fees": "0.13",
            "tradeCount": 19
          },
          "DYDX-USDT": {
            "netProfit": "-5.41790336",
            "fees": "0.06",
            "tradeCount": 7
          },
          "ENA-USDT": {
            "netProfit": "-8.03863192",
            "fees": "0.06",
            "tradeCount": 8
          },
          "ENJ-USDT": {
            "netProfit": "0.93836642",
            "fees": "0.02",
            "tradeCount": 2
          },
          "EOS-USDT": {
            "netProfit": "0.36024495",
            "fees": "0.09",
            "tradeCount": 13
          },
          "ETC-USDT": {
            "netProfit": "0.11750258",
            "fees": "0.04",
            "tradeCount": 6
          },
          "ETH-USDT": {
            "netProfit": "56.33483917",
            "fees": "2.48",
            "tradeCount": 293
          },
          "FET-USDT": {
            "netProfit": "-5.97009138",
            "fees": "0.06",
            "tradeCount": 7
          },
          "FIL-USDT": {
            "netProfit": "-1.88609912",
            "fees": "0.03",
            "tradeCount": 6
          },
          "FLOKI-USDT": {
            "netProfit": "-5.96041199",
            "fees": "0.07",
            "tradeCount": 10
          },
          "FTM-USDT": {
            "netProfit": "0.34752910",
            "fees": "0.11",
            "tradeCount": 16
          },
          "GALA-USDT": {
            "netProfit": "-0.31913277",
            "fees": "0.06",
            "tradeCount": 7
          },
          "HBAR-USDT": {
            "netProfit": "-1.78369992",
            "fees": "0.01",
            "tradeCount": 2
          },
          "INJ-USDT": {
            "netProfit": "-2.89632569",
            "fees": "0.10",
            "tradeCount": 11
          },
          "LINK-USDT": {
            "netProfit": "26.17781901",
            "fees": "0.77",
            "tradeCount": 93
          },
          "LTC-USDT": {
            "netProfit": "-8.04641209",
            "fees": "0.60",
            "tradeCount": 76
          },
          "LUNA-USDT": {
            "netProfit": "-4.24572232",
            "fees": "0.11",
            "tradeCount": 14
          },
          "MANA-USDT": {
            "netProfit": "-6.07999015",
            "fees": "0.01",
            "tradeCount": 1
          },
          "MASK-USDT": {
            "netProfit": "-4.77746257",
            "fees": "0.04",
            "tradeCount": 4
          },
          "MATIC-USDT": {
            "netProfit": "-4.22714796",
            "fees": "0.59",
            "tradeCount": 74
          },
          "NEAR-USDT": {
            "netProfit": "-18.45444126",
            "fees": "0.28",
            "tradeCount": 34
          },
          "ONE-USDT": {
            "netProfit": "-1.08272166",
            "fees": "0.01",
            "tradeCount": 2
          },
          "OP-USDT": {
            "netProfit": "-1.30910115",
            "fees": "0.10",
            "tradeCount": 12
          },
          "PEOPLE-USDT": {
            "netProfit": "-3.90817958",
            "fees": "0.01",
            "tradeCount": 2
          },
          "PEPE-USDT": {
            "netProfit": "-0.71751249",
            "fees": "0.28",
            "tradeCount": 41
          },
          "RNDR-USDT": {
            "netProfit": "4.24909524",
            "fees": "0.09",
            "tradeCount": 8
          },
          "RUNE-USDT": {
            "netProfit": "3.10502580",
            "fees": "0.20",
            "tradeCount": 21
          },
          "SAND-USDT": {
            "netProfit": "-4.56952267",
            "fees": "0.02",
            "tradeCount": 3
          },
          "SHIB-USDT": {
            "netProfit": "-2.18821772",
            "fees": "0.30",
            "tradeCount": 41
          },
          "SOL-USDT": {
            "netProfit": "48.12847836",
            "fees": "1.61",
            "tradeCount": 203
          },
          "SUI-USDT": {
            "netProfit": "11.81832262",
            "fees": "0.46",
            "tradeCount": 60
          },
          "TAO-USDT": {
            "netProfit": "-3.71466438",
            "fees": "0.08",
            "tradeCount": 11
          },
          "TFUEL-USDT": {
            "netProfit": "-2.21273727",
            "fees": "0.01",
            "tradeCount": 2
          },
          "THETA-USDT": {
            "netProfit": "-1.68818657",
            "fees": "0.04",
            "tradeCount": 4
          },
          "TON-USDT": {
            "netProfit": "-0.86794338",
            "fees": "0.02",
            "tradeCount": 4
          },
          "TRB-USDT": {
            "netProfit": "7.26090221",
            "fees": "0.03",
            "tradeCount": 4
          },
          "TRX-USDT": {
            "netProfit": "20.77277796",
            "fees": "2.85",
            "tradeCount": 217
          },
          "TWT-USDT": {
            "netProfit": "-0.91698988",
            "fees": "0.03",
            "tradeCount": 4
          },
          "UNI-USDT": {
            "netProfit": "10.90283880",
            "fees": "0.11",
            "tradeCount": 14
          },
          "VET-USDT": {
            "netProfit": "12.70468090",
            "fees": "0.07",
            "tradeCount": 9
          },
          "WIF-USDT": {
            "netProfit": "-1.62667625",
            "fees": "0.04",
            "tradeCount": 6
          },
          "WLD-USDT": {
            "netProfit": "2.57412927",
            "fees": "0.07",
            "tradeCount": 11
          },
          "XLM-USDT": {
            "netProfit": "6.17778483",
            "fees": "0.02",
            "tradeCount": 3
          },
          "XRP-USDT": {
            "netProfit": "46.60852146",
            "fees": "1.96",
            "tradeCount": 253
          },
          "ZEC-USDT": {
            "netProfit": "19.55904178",
            "fees": "0.16",
            "tradeCount": 22
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.011618853900346005,
        "cagr": -0.006643010872613431,
        "sharpe": -0.07616249747827801,
        "sortino": -0.10596400169328449,
        "calmar": -0.0776025094040096,
        "maxDrawdown": 0.08560304201026515,
        "pessimisticDrawdown": 0.08608179313869338,
        "turnover": 4.607169460203464,
        "costDrag": 0.009333304080976804,
        "tradeCount": 1129,
        "timeInvested": 0.9421875,
        "averageExposure": 0.10179886675070873,
        "fees": "11.02"
      }
    },
    {
      "variant": "primary",
      "lookbacks": [
        5,
        10,
        20,
        30,
        60,
        90,
        150,
        250,
        360
      ],
      "fixedUniverse": null,
      "orderMinimum": "5",
      "costPerSide": 0.004,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "strategy": {
          "kind": "trend-basket"
        },
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "0.03",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.003"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.28945886602684,
        "cagr": 0.0432607061142154,
        "sharpe": 0.5721435588506064,
        "sortino": 0.8269600426174225,
        "calmar": 0.2572052602320787,
        "maxDrawdown": 0.16819526192886128,
        "pessimisticDrawdown": 0.16873371663439274,
        "turnover": 3.443065923692335,
        "costDrag": 0.013855551808184402,
        "tradeCount": 2890,
        "timeInvested": 0.9497946143313556,
        "averageExposure": 0.1006561394286241,
        "fees": "25.37",
        "finalEquity": "1289.46",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 2320,
        "frozenDays": 7,
        "haltedDays": 32,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.19631537159174983,
            "cagr": 0.19631537159174983,
            "sharpe": 1.7587525931276737,
            "sortino": 2.553371296744674,
            "calmar": 4.196293591495609,
            "maxDrawdown": 0.04678304015467629,
            "pessimisticDrawdown": 0.058220752475453254,
            "turnover": 1.820122995062698,
            "costDrag": 0.007298826178021089,
            "tradeCount": 277,
            "timeInvested": 0.958904109589041,
            "averageExposure": 0.08755759897082281,
            "fees": "2.16"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.07923312414024286,
            "cagr": -0.07923312414024286,
            "sharpe": -1.9753611680782592,
            "sortino": -2.448349977698617,
            "calmar": -0.972647800245987,
            "maxDrawdown": 0.08146126904333147,
            "pessimisticDrawdown": 0.08173643037802704,
            "turnover": 1.7361103463124605,
            "costDrag": 0.006983549225509584,
            "tradeCount": 263,
            "timeInvested": 0.852054794520548,
            "averageExposure": 0.042658089158188396,
            "fees": "1.98"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.11082630644943192,
            "cagr": 0.11082630644943192,
            "sharpe": 1.2619151235252273,
            "sortino": 1.9199925854255915,
            "calmar": 1.200221824765255,
            "maxDrawdown": 0.09233818629411097,
            "pessimisticDrawdown": 0.09292574579245487,
            "turnover": 4.558468029190774,
            "costDrag": 0.018323418234381328,
            "tradeCount": 593,
            "timeInvested": 0.9945205479452055,
            "averageExposure": 0.13669001930135216,
            "fees": "5.04"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.11806349716995257,
            "cagr": 0.11772263701193375,
            "sharpe": 1.1623998833624811,
            "sortino": 1.7384706656580635,
            "calmar": 1.1520416687761015,
            "maxDrawdown": 0.10218609291884308,
            "pessimisticDrawdown": 0.10292442935329692,
            "turnover": 3.7415292443593677,
            "costDrag": 0.015059477369142054,
            "tradeCount": 549,
            "timeInvested": 1,
            "averageExposure": 0.13858952461954854,
            "fees": "4.77"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.022299747968319017,
            "cagr": -0.022299747968319017,
            "sharpe": -0.2980801051882851,
            "sortino": -0.3959060541715997,
            "calmar": -0.42177038015565393,
            "maxDrawdown": 0.052871773404498716,
            "pessimisticDrawdown": 0.06314505638769523,
            "turnover": 3.648773891750514,
            "costDrag": 0.014648722811506374,
            "tradeCount": 538,
            "timeInvested": 0.9835616438356164,
            "averageExposure": 0.10871074692294828,
            "fees": "4.94"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.03596284987652587,
            "cagr": -0.03596284987652587,
            "sharpe": -0.6314441083988678,
            "sortino": -0.9002345965013405,
            "calmar": -0.6387899076483995,
            "maxDrawdown": 0.05629840021880937,
            "pessimisticDrawdown": 0.05695650568326197,
            "turnover": 4.955253892451807,
            "costDrag": 0.02001724194499943,
            "tradeCount": 670,
            "timeInvested": 0.9095890410958904,
            "averageExposure": 0.08962693051616892,
            "fees": "6.49"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "11.06009110",
            "fees": "1.18",
            "tradeCount": 141
          },
          "APT-USDT": {
            "netProfit": "6.41944738",
            "fees": "0.05",
            "tradeCount": 5
          },
          "ARB-USDT": {
            "netProfit": "-1.59637314",
            "fees": "0.05",
            "tradeCount": 6
          },
          "ATOM-USDT": {
            "netProfit": "0.25135188",
            "fees": "0.05",
            "tradeCount": 8
          },
          "AVAX-USDT": {
            "netProfit": "13.40862954",
            "fees": "0.57",
            "tradeCount": 68
          },
          "BCH-USDT": {
            "netProfit": "-0.46965861",
            "fees": "0.17",
            "tradeCount": 19
          },
          "BLZ-USDT": {
            "netProfit": "3.17775176",
            "fees": "0.04",
            "tradeCount": 5
          },
          "BNB-USDT": {
            "netProfit": "86.71406699",
            "fees": "3.72",
            "tradeCount": 397
          },
          "BONK-USDT": {
            "netProfit": "-0.58933091",
            "fees": "0.01",
            "tradeCount": 2
          },
          "BTC-USDT": {
            "netProfit": "34.52846869",
            "fees": "4.09",
            "tradeCount": 430
          },
          "BTT-USDT": {
            "netProfit": "-3.51379342",
            "fees": "0.01",
            "tradeCount": 1
          },
          "CFX-USDT": {
            "netProfit": "-1.73533276",
            "fees": "0.01",
            "tradeCount": 2
          },
          "CHZ-USDT": {
            "netProfit": "-4.34709932",
            "fees": "0.06",
            "tradeCount": 9
          },
          "COMP-USDT": {
            "netProfit": "-2.59356051",
            "fees": "0.02",
            "tradeCount": 2
          },
          "DOGE-USDT": {
            "netProfit": "7.79852530",
            "fees": "1.56",
            "tradeCount": 184
          },
          "DOT-USDT": {
            "netProfit": "-7.23491512",
            "fees": "0.13",
            "tradeCount": 19
          },
          "DYDX-USDT": {
            "netProfit": "-5.30077574",
            "fees": "0.06",
            "tradeCount": 7
          },
          "ENA-USDT": {
            "netProfit": "-7.92697619",
            "fees": "0.06",
            "tradeCount": 8
          },
          "ENJ-USDT": {
            "netProfit": "0.89194625",
            "fees": "0.02",
            "tradeCount": 2
          },
          "EOS-USDT": {
            "netProfit": "0.16137204",
            "fees": "0.09",
            "tradeCount": 13
          },
          "ETC-USDT": {
            "netProfit": "0.03506028",
            "fees": "0.04",
            "tradeCount": 6
          },
          "ETH-USDT": {
            "netProfit": "49.97742422",
            "fees": "2.41",
            "tradeCount": 284
          },
          "FET-USDT": {
            "netProfit": "-5.98698591",
            "fees": "0.06",
            "tradeCount": 7
          },
          "FIL-USDT": {
            "netProfit": "-1.32181601",
            "fees": "0.03",
            "tradeCount": 6
          },
          "FLOKI-USDT": {
            "netProfit": "-4.96166883",
            "fees": "0.06",
            "tradeCount": 9
          },
          "FTM-USDT": {
            "netProfit": "0.16953139",
            "fees": "0.11",
            "tradeCount": 16
          },
          "GALA-USDT": {
            "netProfit": "-0.44722721",
            "fees": "0.06",
            "tradeCount": 7
          },
          "HBAR-USDT": {
            "netProfit": "-1.77949573",
            "fees": "0.01",
            "tradeCount": 2
          },
          "INJ-USDT": {
            "netProfit": "-3.04687436",
            "fees": "0.10",
            "tradeCount": 11
          },
          "LINK-USDT": {
            "netProfit": "25.15019188",
            "fees": "0.71",
            "tradeCount": 84
          },
          "LTC-USDT": {
            "netProfit": "-9.38194905",
            "fees": "0.59",
            "tradeCount": 74
          },
          "LUNA-USDT": {
            "netProfit": "-4.37396225",
            "fees": "0.11",
            "tradeCount": 14
          },
          "MANA-USDT": {
            "netProfit": "-6.09224840",
            "fees": "0.01",
            "tradeCount": 1
          },
          "MASK-USDT": {
            "netProfit": "-4.81134712",
            "fees": "0.04",
            "tradeCount": 4
          },
          "MATIC-USDT": {
            "netProfit": "-6.73165322",
            "fees": "0.57",
            "tradeCount": 72
          },
          "NEAR-USDT": {
            "netProfit": "-18.38548289",
            "fees": "0.27",
            "tradeCount": 34
          },
          "ONE-USDT": {
            "netProfit": "-1.10536346",
            "fees": "0.01",
            "tradeCount": 2
          },
          "OP-USDT": {
            "netProfit": "-1.47545719",
            "fees": "0.09",
            "tradeCount": 12
          },
          "PEOPLE-USDT": {
            "netProfit": "-3.87280618",
            "fees": "0.01",
            "tradeCount": 2
          },
          "PEPE-USDT": {
            "netProfit": "0.94450105",
            "fees": "0.28",
            "tradeCount": 41
          },
          "RNDR-USDT": {
            "netProfit": "3.98991604",
            "fees": "0.09",
            "tradeCount": 8
          },
          "RUNE-USDT": {
            "netProfit": "2.68755336",
            "fees": "0.19",
            "tradeCount": 21
          },
          "SAND-USDT": {
            "netProfit": "-4.61684102",
            "fees": "0.02",
            "tradeCount": 3
          },
          "SHIB-USDT": {
            "netProfit": "-2.76419258",
            "fees": "0.30",
            "tradeCount": 41
          },
          "SOL-USDT": {
            "netProfit": "43.95884232",
            "fees": "1.56",
            "tradeCount": 199
          },
          "SUI-USDT": {
            "netProfit": "9.95225194",
            "fees": "0.44",
            "tradeCount": 58
          },
          "TAO-USDT": {
            "netProfit": "-3.77847141",
            "fees": "0.08",
            "tradeCount": 11
          },
          "TFUEL-USDT": {
            "netProfit": "-2.23773026",
            "fees": "0.01",
            "tradeCount": 2
          },
          "THETA-USDT": {
            "netProfit": "-1.76229110",
            "fees": "0.04",
            "tradeCount": 4
          },
          "TON-USDT": {
            "netProfit": "-1.49985669",
            "fees": "0.02",
            "tradeCount": 3
          },
          "TRB-USDT": {
            "netProfit": "7.14513758",
            "fees": "0.03",
            "tradeCount": 4
          },
          "TRX-USDT": {
            "netProfit": "15.37158967",
            "fees": "2.76",
            "tradeCount": 214
          },
          "TWT-USDT": {
            "netProfit": "-0.96127657",
            "fees": "0.03",
            "tradeCount": 4
          },
          "UNI-USDT": {
            "netProfit": "10.23871382",
            "fees": "0.10",
            "tradeCount": 12
          },
          "VET-USDT": {
            "netProfit": "12.55382553",
            "fees": "0.07",
            "tradeCount": 9
          },
          "WIF-USDT": {
            "netProfit": "-1.76664125",
            "fees": "0.02",
            "tradeCount": 4
          },
          "WLD-USDT": {
            "netProfit": "2.94821425",
            "fees": "0.06",
            "tradeCount": 9
          },
          "XLM-USDT": {
            "netProfit": "6.14280267",
            "fees": "0.02",
            "tradeCount": 3
          },
          "XRP-USDT": {
            "netProfit": "43.99351699",
            "fees": "1.89",
            "tradeCount": 246
          },
          "ZEC-USDT": {
            "netProfit": "18.25759650",
            "fees": "0.13",
            "tradeCount": 19
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.02757438695076464,
        "cagr": -0.015820426550135158,
        "sharpe": -0.2251055444258334,
        "sortino": -0.31138643370180014,
        "calmar": -0.1664109000374831,
        "maxDrawdown": 0.09506845132483327,
        "pessimisticDrawdown": 0.09550926195425762,
        "turnover": 4.533197960005307,
        "costDrag": 0.01827239771080013,
        "tradeCount": 1095,
        "timeInvested": 0.9390625,
        "averageExposure": 0.10227961181852659,
        "fees": "10.56"
      }
    },
    {
      "variant": "primary",
      "lookbacks": [
        5,
        10,
        20,
        30,
        60,
        90,
        150,
        250,
        360
      ],
      "fixedUniverse": null,
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 1,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "strategy": {
          "kind": "trend-basket"
        },
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "0.03",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.3250734288762802,
        "cagr": 0.04800661902212666,
        "sharpe": 0.6285507293445258,
        "sortino": 0.9067580188840448,
        "calmar": 0.300104658559465,
        "maxDrawdown": 0.15996625728025568,
        "pessimisticDrawdown": 0.16064348003971066,
        "turnover": 3.7511183860653747,
        "costDrag": 0.007585913284612297,
        "tradeCount": 3187,
        "timeInvested": 0.952076677316294,
        "averageExposure": 0.09920641451591673,
        "fees": "28.04",
        "finalEquity": "1325.07",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 2291,
        "frozenDays": 6,
        "haltedDays": 26,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.20529015759466995,
            "cagr": 0.20529015759466995,
            "sharpe": 1.8482230175217214,
            "sortino": 2.701290073291729,
            "calmar": 4.874875894503132,
            "maxDrawdown": 0.04211187362249639,
            "pessimisticDrawdown": 0.058342462570763004,
            "turnover": 2.0765494786588645,
            "costDrag": 0.004172640447323373,
            "tradeCount": 317,
            "timeInvested": 0.9643835616438357,
            "averageExposure": 0.08610872287291994,
            "fees": "2.47"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.0833859816570981,
            "cagr": -0.0833859816570981,
            "sharpe": -1.8231985216355155,
            "sortino": -2.1347691791702275,
            "calmar": -0.9744474907458534,
            "maxDrawdown": 0.0855725756893001,
            "pessimisticDrawdown": 0.08945280739316717,
            "turnover": 1.8527651263796612,
            "costDrag": 0.0037573788007078516,
            "tradeCount": 283,
            "timeInvested": 0.8575342465753425,
            "averageExposure": 0.03935051488096199,
            "fees": "2.14"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.12251491534646841,
            "cagr": 0.12251491534646841,
            "sharpe": 1.3934367331070343,
            "sortino": 2.171346895134936,
            "calmar": 1.503611226118371,
            "maxDrawdown": 0.08148044735123805,
            "pessimisticDrawdown": 0.08222094420800026,
            "turnover": 4.929937465098113,
            "costDrag": 0.009958929634703993,
            "tradeCount": 639,
            "timeInvested": 0.9917808219178083,
            "averageExposure": 0.13573420454880572,
            "fees": "5.49"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.1207710786051912,
            "cagr": 0.12042198856495911,
            "sharpe": 1.1716706472446197,
            "sortino": 1.752785195645585,
            "calmar": 1.2062252978230705,
            "maxDrawdown": 0.09983374480894253,
            "pessimisticDrawdown": 0.10075508342171531,
            "turnover": 4.192771987008171,
            "costDrag": 0.008471116762028845,
            "tradeCount": 637,
            "timeInvested": 1,
            "averageExposure": 0.13839760048040678,
            "fees": "5.45"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.017200124281616214,
            "cagr": -0.017200124281616214,
            "sharpe": -0.2269400903235041,
            "sortino": -0.30209914383279085,
            "calmar": -0.36399203300488125,
            "maxDrawdown": 0.047254122953250335,
            "pessimisticDrawdown": 0.059991908530407485,
            "turnover": 4.014667033341485,
            "costDrag": 0.008083423184769232,
            "tradeCount": 604,
            "timeInvested": 0.9835616438356164,
            "averageExposure": 0.10764604263512897,
            "fees": "5.54"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.02996431390949139,
            "cagr": -0.02996431390949139,
            "sharpe": -0.5389008587945568,
            "sortino": -0.7523816831410277,
            "calmar": -0.6271031496805285,
            "maxDrawdown": 0.04778211355620908,
            "pessimisticDrawdown": 0.049218268945210135,
            "turnover": 5.192609841899002,
            "costDrag": 0.010569120281405218,
            "tradeCount": 707,
            "timeInvested": 0.915068493150685,
            "averageExposure": 0.08789402856504691,
            "fees": "6.95"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "12.92017992",
            "fees": "1.27",
            "tradeCount": 149
          },
          "APT-USDT": {
            "netProfit": "3.64812454",
            "fees": "0.06",
            "tradeCount": 7
          },
          "ARB-USDT": {
            "netProfit": "-1.46350894",
            "fees": "0.05",
            "tradeCount": 6
          },
          "ATOM-USDT": {
            "netProfit": "-2.78861847",
            "fees": "0.05",
            "tradeCount": 7
          },
          "AVAX-USDT": {
            "netProfit": "11.84155608",
            "fees": "0.62",
            "tradeCount": 77
          },
          "BCH-USDT": {
            "netProfit": "0.44221686",
            "fees": "0.18",
            "tradeCount": 20
          },
          "BLZ-USDT": {
            "netProfit": "3.03803202",
            "fees": "0.04",
            "tradeCount": 5
          },
          "BNB-USDT": {
            "netProfit": "99.84115519",
            "fees": "4.05",
            "tradeCount": 426
          },
          "BONK-USDT": {
            "netProfit": "-0.53185400",
            "fees": "0.01",
            "tradeCount": 2
          },
          "BTC-USDT": {
            "netProfit": "41.58112696",
            "fees": "4.59",
            "tradeCount": 481
          },
          "BTT-USDT": {
            "netProfit": "-3.70920862",
            "fees": "0.01",
            "tradeCount": 1
          },
          "CFX-USDT": {
            "netProfit": "-1.51375036",
            "fees": "0.01",
            "tradeCount": 2
          },
          "CHZ-USDT": {
            "netProfit": "-6.30745676",
            "fees": "0.06",
            "tradeCount": 9
          },
          "COMP-USDT": {
            "netProfit": "-3.35394162",
            "fees": "0.02",
            "tradeCount": 2
          },
          "DOGE-USDT": {
            "netProfit": "6.22517852",
            "fees": "1.70",
            "tradeCount": 199
          },
          "DOT-USDT": {
            "netProfit": "-5.99750363",
            "fees": "0.15",
            "tradeCount": 23
          },
          "DYDX-USDT": {
            "netProfit": "-5.26355734",
            "fees": "0.08",
            "tradeCount": 11
          },
          "ENA-USDT": {
            "netProfit": "-1.50638921",
            "fees": "0.14",
            "tradeCount": 18
          },
          "ENJ-USDT": {
            "netProfit": "1.05075365",
            "fees": "0.02",
            "tradeCount": 2
          },
          "EOS-USDT": {
            "netProfit": "2.40278466",
            "fees": "0.10",
            "tradeCount": 13
          },
          "ETC-USDT": {
            "netProfit": "-0.40479383",
            "fees": "0.04",
            "tradeCount": 6
          },
          "ETH-USDT": {
            "netProfit": "53.43072269",
            "fees": "2.88",
            "tradeCount": 345
          },
          "FET-USDT": {
            "netProfit": "-4.64859753",
            "fees": "0.06",
            "tradeCount": 7
          },
          "FIL-USDT": {
            "netProfit": "-1.12857132",
            "fees": "0.02",
            "tradeCount": 4
          },
          "FLOKI-USDT": {
            "netProfit": "-8.74987166",
            "fees": "0.08",
            "tradeCount": 13
          },
          "FTM-USDT": {
            "netProfit": "-2.61001184",
            "fees": "0.10",
            "tradeCount": 14
          },
          "GALA-USDT": {
            "netProfit": "-0.05988641",
            "fees": "0.06",
            "tradeCount": 7
          },
          "HBAR-USDT": {
            "netProfit": "-2.53434853",
            "fees": "0.02",
            "tradeCount": 4
          },
          "INJ-USDT": {
            "netProfit": "-4.67446813",
            "fees": "0.11",
            "tradeCount": 13
          },
          "LINK-USDT": {
            "netProfit": "18.22959465",
            "fees": "0.80",
            "tradeCount": 97
          },
          "LTC-USDT": {
            "netProfit": "-8.08747060",
            "fees": "0.64",
            "tradeCount": 82
          },
          "LUNA-USDT": {
            "netProfit": "-3.57617957",
            "fees": "0.11",
            "tradeCount": 14
          },
          "MANA-USDT": {
            "netProfit": "-6.14409265",
            "fees": "0.01",
            "tradeCount": 1
          },
          "MASK-USDT": {
            "netProfit": "-2.76368166",
            "fees": "0.03",
            "tradeCount": 3
          },
          "MATIC-USDT": {
            "netProfit": "-2.58550782",
            "fees": "0.64",
            "tradeCount": 78
          },
          "NEAR-USDT": {
            "netProfit": "-12.77109396",
            "fees": "0.27",
            "tradeCount": 33
          },
          "ONE-USDT": {
            "netProfit": "-1.71030128",
            "fees": "0.01",
            "tradeCount": 2
          },
          "OP-USDT": {
            "netProfit": "-2.19828661",
            "fees": "0.10",
            "tradeCount": 13
          },
          "PEOPLE-USDT": {
            "netProfit": "-3.45118106",
            "fees": "0.02",
            "tradeCount": 2
          },
          "PEPE-USDT": {
            "netProfit": "1.26314481",
            "fees": "0.29",
            "tradeCount": 43
          },
          "RNDR-USDT": {
            "netProfit": "3.23061141",
            "fees": "0.10",
            "tradeCount": 10
          },
          "RUNE-USDT": {
            "netProfit": "2.42699434",
            "fees": "0.20",
            "tradeCount": 21
          },
          "SAND-USDT": {
            "netProfit": "-4.14732323",
            "fees": "0.03",
            "tradeCount": 4
          },
          "SHIB-USDT": {
            "netProfit": "-6.73764171",
            "fees": "0.30",
            "tradeCount": 39
          },
          "SOL-USDT": {
            "netProfit": "45.33607821",
            "fees": "1.68",
            "tradeCount": 211
          },
          "SUI-USDT": {
            "netProfit": "9.51570965",
            "fees": "0.49",
            "tradeCount": 65
          },
          "TAO-USDT": {
            "netProfit": "-3.39312735",
            "fees": "0.08",
            "tradeCount": 11
          },
          "TFUEL-USDT": {
            "netProfit": "-2.31293663",
            "fees": "0.01",
            "tradeCount": 2
          },
          "THETA-USDT": {
            "netProfit": "0.26857280",
            "fees": "0.04",
            "tradeCount": 4
          },
          "TON-USDT": {
            "netProfit": "-0.96752062",
            "fees": "0.02",
            "tradeCount": 4
          },
          "TRB-USDT": {
            "netProfit": "7.52274825",
            "fees": "0.03",
            "tradeCount": 4
          },
          "TRX-USDT": {
            "netProfit": "23.41000477",
            "fees": "2.87",
            "tradeCount": 222
          },
          "TWT-USDT": {
            "netProfit": "-0.78476028",
            "fees": "0.03",
            "tradeCount": 4
          },
          "UNI-USDT": {
            "netProfit": "7.93332488",
            "fees": "0.12",
            "tradeCount": 15
          },
          "VET-USDT": {
            "netProfit": "17.72851964",
            "fees": "0.10",
            "tradeCount": 13
          },
          "WIF-USDT": {
            "netProfit": "-2.33261710",
            "fees": "0.03",
            "tradeCount": 5
          },
          "WLD-USDT": {
            "netProfit": "1.53552440",
            "fees": "0.08",
            "tradeCount": 13
          },
          "XLM-USDT": {
            "netProfit": "1.67710043",
            "fees": "0.01",
            "tradeCount": 2
          },
          "XRP-USDT": {
            "netProfit": "51.59091760",
            "fees": "2.15",
            "tradeCount": 275
          },
          "ZEC-USDT": {
            "netProfit": "18.19281225",
            "fees": "0.17",
            "tradeCount": 22
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.020971830454929563,
        "cagr": -0.01201493262863329,
        "sharpe": -0.16788057918069138,
        "sortino": -0.2297633288352481,
        "calmar": -0.1410070510980303,
        "maxDrawdown": 0.08520802708142816,
        "pessimisticDrawdown": 0.08552725050874747,
        "turnover": 4.794600594340222,
        "costDrag": 0.009721835714749539,
        "tradeCount": 1174,
        "timeInvested": 0.9421875,
        "averageExposure": 0.10078194640124243,
        "fees": "11.40"
      }
    }
  ],
  "informationalRuns": [
    {
      "variant": "long-lookbacks",
      "lookbacks": [
        20,
        30,
        60,
        90,
        150,
        250,
        360
      ],
      "fixedUniverse": null,
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "strategy": {
          "kind": "trend-basket"
        },
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "0.03",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.3445250649244298,
        "cagr": 0.05055397511873405,
        "sharpe": 0.6594829707652724,
        "sortino": 0.9459663059216435,
        "calmar": 0.31602377612795474,
        "maxDrawdown": 0.15996889771440892,
        "pessimisticDrawdown": 0.16049804989999925,
        "turnover": 1.86667077214766,
        "costDrag": 0.0037730549297706564,
        "tradeCount": 1443,
        "timeInvested": 0.8936558649018713,
        "averageExposure": 0.09324664359184151,
        "fees": "14.01",
        "finalEquity": "1344.53",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 685,
        "frozenDays": 7,
        "haltedDays": 17,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.2032657382054499,
            "cagr": 0.2032657382054499,
            "sharpe": 1.7779981396467772,
            "sortino": 2.5661431340064564,
            "calmar": 3.622034391549679,
            "maxDrawdown": 0.056119218160842234,
            "pessimisticDrawdown": 0.06437435537771863,
            "turnover": 1.4503924628682314,
            "costDrag": 0.0029190095874879252,
            "tradeCount": 207,
            "timeInvested": 0.9452054794520548,
            "averageExposure": 0.08894107858826678,
            "fees": "1.73"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.059918224835651124,
            "cagr": -0.059918224835651124,
            "sharpe": -1.8985354657326392,
            "sortino": -2.2388073028032722,
            "calmar": -0.9623279987696819,
            "maxDrawdown": 0.062263827834434245,
            "pessimisticDrawdown": 0.062636244480609,
            "turnover": 0.8489499023038185,
            "costDrag": 0.001713205622035203,
            "tradeCount": 124,
            "timeInvested": 0.6821917808219178,
            "averageExposure": 0.025539214013147373,
            "fees": "0.99"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.09435113394724093,
            "cagr": 0.09435113394724093,
            "sharpe": 1.1483648362670582,
            "sortino": 1.7238129299520721,
            "calmar": 1.1034564776751081,
            "maxDrawdown": 0.08550507958957383,
            "pessimisticDrawdown": 0.08608113800518465,
            "turnover": 2.5375143369568596,
            "costDrag": 0.0051293090422532975,
            "tradeCount": 288,
            "timeInvested": 0.9835616438356164,
            "averageExposure": 0.12311747304807252,
            "fees": "2.85"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.11973323270806002,
            "cagr": 0.11938729938087711,
            "sharpe": 1.1158233041606167,
            "sortino": 1.6483702885211804,
            "calmar": 1.1519932704604305,
            "maxDrawdown": 0.1036354138884511,
            "pessimisticDrawdown": 0.10676968427084564,
            "turnover": 2.394169297965697,
            "costDrag": 0.004841256064292131,
            "tradeCount": 325,
            "timeInvested": 1,
            "averageExposure": 0.14176369458437563,
            "fees": "3.10"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.009118969373730912,
            "cagr": -0.009118969373730912,
            "sharpe": -0.10098462978436772,
            "sortino": -0.1342809384716701,
            "calmar": -0.177427148856007,
            "maxDrawdown": 0.05139556957617301,
            "pessimisticDrawdown": 0.05935496216158681,
            "turnover": 1.738800708770339,
            "costDrag": 0.003507978802014429,
            "tradeCount": 230,
            "timeInvested": 0.9534246575342465,
            "averageExposure": 0.10378143914821938,
            "fees": "2.40"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.021076071917288997,
            "cagr": -0.021076071917288997,
            "sharpe": -0.36926063599996883,
            "sortino": -0.5164043158801587,
            "calmar": -0.3947818297576603,
            "maxDrawdown": 0.05338663111781689,
            "pessimisticDrawdown": 0.05371540094900062,
            "turnover": 2.1748056943134406,
            "costDrag": 0.00441391024108041,
            "tradeCount": 269,
            "timeInvested": 0.7972602739726027,
            "averageExposure": 0.0762040387415909,
            "fees": "2.95"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "7.22273793",
            "fees": "0.70",
            "tradeCount": 84
          },
          "APT-USDT": {
            "netProfit": "6.43936268",
            "fees": "0.04",
            "tradeCount": 4
          },
          "ARB-USDT": {
            "netProfit": "-2.10731380",
            "fees": "0.03",
            "tradeCount": 4
          },
          "ATOM-USDT": {
            "netProfit": "-0.32461988",
            "fees": "0.04",
            "tradeCount": 4
          },
          "AVAX-USDT": {
            "netProfit": "15.36853024",
            "fees": "0.39",
            "tradeCount": 47
          },
          "BCH-USDT": {
            "netProfit": "-6.88795137",
            "fees": "0.17",
            "tradeCount": 18
          },
          "BLZ-USDT": {
            "netProfit": "1.17564667",
            "fees": "0.04",
            "tradeCount": 4
          },
          "BNB-USDT": {
            "netProfit": "99.14622416",
            "fees": "1.90",
            "tradeCount": 165
          },
          "BONK-USDT": {
            "netProfit": "-0.44686810",
            "fees": "0.02",
            "tradeCount": 2
          },
          "BTC-USDT": {
            "netProfit": "48.97818811",
            "fees": "1.88",
            "tradeCount": 177
          },
          "BTT-USDT": {
            "netProfit": "-3.79620251",
            "fees": "0.01",
            "tradeCount": 1
          },
          "CFX-USDT": {
            "netProfit": "-1.73021207",
            "fees": "0.01",
            "tradeCount": 2
          },
          "CHZ-USDT": {
            "netProfit": "-5.70751544",
            "fees": "0.06",
            "tradeCount": 10
          },
          "COMP-USDT": {
            "netProfit": "-3.33163479",
            "fees": "0.03",
            "tradeCount": 2
          },
          "DOGE-USDT": {
            "netProfit": "5.26258253",
            "fees": "0.79",
            "tradeCount": 80
          },
          "DOT-USDT": {
            "netProfit": "-3.30822558",
            "fees": "0.07",
            "tradeCount": 9
          },
          "DYDX-USDT": {
            "netProfit": "-4.66328255",
            "fees": "0.06",
            "tradeCount": 6
          },
          "ENA-USDT": {
            "netProfit": "-5.86534749",
            "fees": "0.07",
            "tradeCount": 7
          },
          "ENJ-USDT": {
            "netProfit": "0.94508504",
            "fees": "0.02",
            "tradeCount": 2
          },
          "EOS-USDT": {
            "netProfit": "-2.95000528",
            "fees": "0.08",
            "tradeCount": 10
          },
          "ETC-USDT": {
            "netProfit": "1.11601717",
            "fees": "0.03",
            "tradeCount": 4
          },
          "ETH-USDT": {
            "netProfit": "59.04223819",
            "fees": "1.20",
            "tradeCount": 135
          },
          "FET-USDT": {
            "netProfit": "-6.91636738",
            "fees": "0.06",
            "tradeCount": 8
          },
          "FIL-USDT": {
            "netProfit": "-1.15848488",
            "fees": "0.01",
            "tradeCount": 2
          },
          "FLOKI-USDT": {
            "netProfit": "-7.43736207",
            "fees": "0.05",
            "tradeCount": 8
          },
          "FTM-USDT": {
            "netProfit": "7.94822162",
            "fees": "0.07",
            "tradeCount": 9
          },
          "GALA-USDT": {
            "netProfit": "0.04802757",
            "fees": "0.05",
            "tradeCount": 5
          },
          "HBAR-USDT": {
            "netProfit": "-2.28263696",
            "fees": "0.02",
            "tradeCount": 2
          },
          "INJ-USDT": {
            "netProfit": "-1.15862157",
            "fees": "0.09",
            "tradeCount": 10
          },
          "LINK-USDT": {
            "netProfit": "29.13730905",
            "fees": "0.51",
            "tradeCount": 53
          },
          "LTC-USDT": {
            "netProfit": "-13.35611513",
            "fees": "0.37",
            "tradeCount": 41
          },
          "LUNA-USDT": {
            "netProfit": "-9.71594075",
            "fees": "0.12",
            "tradeCount": 14
          },
          "MANA-USDT": {
            "netProfit": "-1.80513241",
            "fees": "0.01",
            "tradeCount": 2
          },
          "MASK-USDT": {
            "netProfit": "-3.89540370",
            "fees": "0.03",
            "tradeCount": 3
          },
          "MATIC-USDT": {
            "netProfit": "-8.18551741",
            "fees": "0.33",
            "tradeCount": 39
          },
          "NEAR-USDT": {
            "netProfit": "-15.10890995",
            "fees": "0.17",
            "tradeCount": 16
          },
          "ONE-USDT": {
            "netProfit": "-2.26051921",
            "fees": "0.02",
            "tradeCount": 2
          },
          "OP-USDT": {
            "netProfit": "-2.30613485",
            "fees": "0.06",
            "tradeCount": 7
          },
          "PEOPLE-USDT": {
            "netProfit": "-4.20178901",
            "fees": "0.02",
            "tradeCount": 2
          },
          "PEPE-USDT": {
            "netProfit": "-2.10661252",
            "fees": "0.14",
            "tradeCount": 20
          },
          "RNDR-USDT": {
            "netProfit": "3.79092846",
            "fees": "0.11",
            "tradeCount": 9
          },
          "RUNE-USDT": {
            "netProfit": "4.88039583",
            "fees": "0.18",
            "tradeCount": 19
          },
          "SAND-USDT": {
            "netProfit": "-5.24873129",
            "fees": "0.03",
            "tradeCount": 4
          },
          "SHIB-USDT": {
            "netProfit": "-2.61758432",
            "fees": "0.17",
            "tradeCount": 18
          },
          "SOL-USDT": {
            "netProfit": "58.78107534",
            "fees": "0.80",
            "tradeCount": 98
          },
          "SUI-USDT": {
            "netProfit": "11.68655336",
            "fees": "0.28",
            "tradeCount": 35
          },
          "TAO-USDT": {
            "netProfit": "-4.16555575",
            "fees": "0.04",
            "tradeCount": 5
          },
          "TFUEL-USDT": {
            "netProfit": "-2.85710582",
            "fees": "0.02",
            "tradeCount": 2
          },
          "THETA-USDT": {
            "netProfit": "-1.47589803",
            "fees": "0.04",
            "tradeCount": 4
          },
          "TRB-USDT": {
            "netProfit": "8.47460321",
            "fees": "0.03",
            "tradeCount": 4
          },
          "TRX-USDT": {
            "netProfit": "26.68970045",
            "fees": "1.25",
            "tradeCount": 71
          },
          "UNI-USDT": {
            "netProfit": "9.01136277",
            "fees": "0.09",
            "tradeCount": 9
          },
          "VET-USDT": {
            "netProfit": "16.60741173",
            "fees": "0.09",
            "tradeCount": 11
          },
          "WIF-USDT": {
            "netProfit": "-0.96162084",
            "fees": "0.02",
            "tradeCount": 4
          },
          "WLD-USDT": {
            "netProfit": "1.28789569",
            "fees": "0.05",
            "tradeCount": 7
          },
          "XLM-USDT": {
            "netProfit": "3.48275135",
            "fees": "0.02",
            "tradeCount": 3
          },
          "XRP-USDT": {
            "netProfit": "41.55990429",
            "fees": "0.92",
            "tradeCount": 103
          },
          "ZEC-USDT": {
            "netProfit": "16.78353420",
            "fees": "0.12",
            "tradeCount": 17
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.004552061520718409,
        "cagr": -0.0025986420457576598,
        "sharpe": -0.012177717724781134,
        "sortino": -0.01663682812224013,
        "calmar": -0.039890167053756156,
        "maxDrawdown": 0.0651449276272952,
        "pessimisticDrawdown": 0.06547907006204419,
        "turnover": 2.0592266009752427,
        "costDrag": 0.004169867624277091,
        "tradeCount": 449,
        "timeInvested": 0.8578125,
        "averageExposure": 0.09179294123226175,
        "fees": "4.93"
      }
    },
    {
      "variant": "fixed-universe",
      "lookbacks": [
        5,
        10,
        20,
        30,
        60,
        90,
        150,
        250,
        360
      ],
      "fixedUniverse": [
        "BTC-USDT",
        "ETH-USDT",
        "XRP-USDT",
        "LTC-USDT",
        "BCH-USDT",
        "LINK-USDT",
        "ADA-USDT",
        "BNB-USDT",
        "XLM-USDT",
        "EOS-USDT",
        "TRX-USDT",
        "VET-USDT"
      ],
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "strategy": {
          "kind": "trend-basket"
        },
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "0.03",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.57370045577176,
        "cagr": 0.0784632870606341,
        "sharpe": 0.9049783783421836,
        "sortino": 1.3895794382167566,
        "calmar": 0.60881413865224,
        "maxDrawdown": 0.12887888450542873,
        "pessimisticDrawdown": 0.13020539185637858,
        "turnover": 4.405056074473177,
        "costDrag": 0.008903968181863049,
        "tradeCount": 3820,
        "timeInvested": 0.9484253765403925,
        "averageExposure": 0.10697097602460078,
        "fees": "35.90",
        "finalEquity": "1573.70",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 2050,
        "frozenDays": 7,
        "haltedDays": 8,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.2025519001660201,
            "cagr": 0.2025519001660201,
            "sharpe": 1.6545866198452064,
            "sortino": 2.3375692138072557,
            "calmar": 2.6384807228624254,
            "maxDrawdown": 0.07676838356668997,
            "pessimisticDrawdown": 0.08001981801970535,
            "turnover": 1.8933631116678105,
            "costDrag": 0.003813292962073482,
            "tradeCount": 298,
            "timeInvested": 0.9260273972602739,
            "averageExposure": 0.08393541429408527,
            "fees": "2.28"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.04462764264951147,
            "cagr": -0.04462764264951147,
            "sharpe": -1.2355991621638467,
            "sortino": -1.5642469914610548,
            "calmar": -0.7772214740239837,
            "maxDrawdown": 0.057419466832866146,
            "pessimisticDrawdown": 0.059787185469625685,
            "turnover": 2.698937035355727,
            "costDrag": 0.005478711359475253,
            "tradeCount": 413,
            "timeInvested": 0.8191780821917808,
            "averageExposure": 0.040261780359400326,
            "fees": "3.19"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.10995328080590006,
            "cagr": 0.10995328080590006,
            "sharpe": 1.255385479092536,
            "sortino": 1.808187749542871,
            "calmar": 2.2314514466977027,
            "maxDrawdown": 0.049274332618179324,
            "pessimisticDrawdown": 0.050722058501626296,
            "turnover": 5.943686782883353,
            "costDrag": 0.012041214876716515,
            "tradeCount": 775,
            "timeInvested": 1,
            "averageExposure": 0.1626364189694082,
            "fees": "6.95"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.2762843673596962,
            "cagr": 0.27543395839118845,
            "sharpe": 1.9364951352426092,
            "sortino": 3.5609343482073545,
            "calmar": 3.2123895918895236,
            "maxDrawdown": 0.0857411439405077,
            "pessimisticDrawdown": 0.08661665911870992,
            "turnover": 5.272357637838272,
            "costDrag": 0.010667067619229519,
            "tradeCount": 763,
            "timeInvested": 1,
            "averageExposure": 0.15394468283692905,
            "fees": "7.21"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": 0.0006495057837196949,
            "cagr": 0.0006495057837196949,
            "sharpe": 0.04369453855002733,
            "sortino": 0.059754049946048444,
            "calmar": 0.012696896161976515,
            "maxDrawdown": 0.051154689731556166,
            "pessimisticDrawdown": 0.0616911650123763,
            "turnover": 4.315098813974127,
            "costDrag": 0.008681381266673007,
            "tradeCount": 725,
            "timeInvested": 1,
            "averageExposure": 0.1136366791089119,
            "fees": "7.04"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.0337012089423846,
            "cagr": -0.0337012089423846,
            "sharpe": -0.6820189503638402,
            "sortino": -1.0572883904101662,
            "calmar": -0.6524043114070122,
            "maxDrawdown": 0.051656937811619695,
            "pessimisticDrawdown": 0.0522838967683207,
            "turnover": 5.779572643511951,
            "costDrag": 0.011688474038068405,
            "tradeCount": 846,
            "timeInvested": 0.9452054794520548,
            "averageExposure": 0.08728218549171207,
            "fees": "9.24"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "64.76992123",
            "fees": "2.01",
            "tradeCount": 235
          },
          "BCH-USDT": {
            "netProfit": "15.11972607",
            "fees": "2.50",
            "tradeCount": 285
          },
          "BNB-USDT": {
            "netProfit": "95.79766439",
            "fees": "4.35",
            "tradeCount": 424
          },
          "BTC-USDT": {
            "netProfit": "41.18869532",
            "fees": "4.76",
            "tradeCount": 460
          },
          "EOS-USDT": {
            "netProfit": "8.96347374",
            "fees": "1.37",
            "tradeCount": 171
          },
          "ETH-USDT": {
            "netProfit": "54.75927569",
            "fees": "2.91",
            "tradeCount": 342
          },
          "LINK-USDT": {
            "netProfit": "23.36743500",
            "fees": "2.19",
            "tradeCount": 255
          },
          "LTC-USDT": {
            "netProfit": "-17.01759957",
            "fees": "3.12",
            "tradeCount": 363
          },
          "TRX-USDT": {
            "netProfit": "118.31995307",
            "fees": "5.99",
            "tradeCount": 457
          },
          "VET-USDT": {
            "netProfit": "62.17681009",
            "fees": "1.94",
            "tradeCount": 232
          },
          "XLM-USDT": {
            "netProfit": "60.12291434",
            "fees": "2.49",
            "tradeCount": 309
          },
          "XRP-USDT": {
            "netProfit": "46.13218640",
            "fees": "2.28",
            "tradeCount": 287
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.007096233461928669,
        "cagr": -0.004053261691298937,
        "sharpe": -0.03776053368512985,
        "sortino": -0.05484647803842065,
        "calmar": -0.046582461532173026,
        "maxDrawdown": 0.0870126128585858,
        "pessimisticDrawdown": 0.0880090932503448,
        "turnover": 5.325759128237508,
        "costDrag": 0.010750090855680513,
        "tradeCount": 1423,
        "timeInvested": 0.96875,
        "averageExposure": 0.10510626339655445,
        "fees": "15.08"
      }
    },
    {
      "variant": "no-order-minimum",
      "lookbacks": [
        5,
        10,
        20,
        30,
        60,
        90,
        150,
        250,
        360
      ],
      "fixedUniverse": null,
      "orderMinimum": "0",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "strategy": {
          "kind": "trend-basket"
        },
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "0.03",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.3199989344396399,
        "cagr": 0.047336948055193506,
        "sharpe": 0.637619627706418,
        "sortino": 0.9297851072503363,
        "calmar": 0.2963260293475887,
        "maxDrawdown": 0.15974616931024826,
        "pessimisticDrawdown": 0.16011847100942786,
        "turnover": 4.7060522035273955,
        "costDrag": 0.009542494415086316,
        "tradeCount": 7639,
        "timeInvested": 0.9707895937927887,
        "averageExposure": 0.09769734507308402,
        "fees": "35.10",
        "finalEquity": "1320.00",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 8,
        "changesDelayedByMinimum": 0,
        "frozenDays": 7,
        "haltedDays": 16,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.20278422997105006,
            "cagr": 0.20278422997105006,
            "sharpe": 1.8735566409199889,
            "sortino": 2.7615411008212933,
            "calmar": 4.441535542253758,
            "maxDrawdown": 0.04565633395070204,
            "pessimisticDrawdown": 0.05760527586609233,
            "turnover": 2.919272113053287,
            "costDrag": 0.005869503329485082,
            "tradeCount": 1266,
            "timeInvested": 0.9671232876712329,
            "averageExposure": 0.08574750629066258,
            "fees": "3.47"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.0746510867996425,
            "cagr": -0.0746510867996425,
            "sharpe": -2.075341193821768,
            "sortino": -2.5555460707514466,
            "calmar": -0.9749934954399052,
            "maxDrawdown": 0.07656572802668887,
            "pessimisticDrawdown": 0.07660868925263854,
            "turnover": 3.4533895967645996,
            "costDrag": 0.0069974211634827675,
            "tradeCount": 1209,
            "timeInvested": 0.915068493150685,
            "averageExposure": 0.037479402369567046,
            "fees": "3.99"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.10985740476581096,
            "cagr": 0.10985740476581096,
            "sharpe": 1.3019314586441448,
            "sortino": 1.9879779051221353,
            "calmar": 1.2843328375738983,
            "maxDrawdown": 0.08553655372802843,
            "pessimisticDrawdown": 0.08594173640313174,
            "turnover": 5.97077648586069,
            "costDrag": 0.012083832592451318,
            "tradeCount": 1342,
            "timeInvested": 1,
            "averageExposure": 0.12936041838856505,
            "fees": "6.67"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.12310069590458039,
            "cagr": 0.12274451056872526,
            "sharpe": 1.2301092338606385,
            "sortino": 1.8514957879652716,
            "calmar": 1.3329091696621302,
            "maxDrawdown": 0.09208767811225944,
            "pessimisticDrawdown": 0.09270535994171301,
            "turnover": 4.932874275230135,
            "costDrag": 0.009994351620166438,
            "tradeCount": 1356,
            "timeInvested": 1,
            "averageExposure": 0.13705924313246362,
            "fees": "6.35"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.020905187554323024,
            "cagr": -0.020905187554323024,
            "sharpe": -0.28079230932375443,
            "sortino": -0.374845622980288,
            "calmar": -0.3711458551243262,
            "maxDrawdown": 0.05632607037284633,
            "pessimisticDrawdown": 0.05661617845100533,
            "turnover": 4.913970086148411,
            "costDrag": 0.00995002366688193,
            "tradeCount": 1257,
            "timeInvested": 0.9945205479452055,
            "averageExposure": 0.10765356013160056,
            "fees": "6.74"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.028216085136066993,
            "cagr": -0.028216085136066993,
            "sharpe": -0.48675412701526005,
            "sortino": -0.7035882955117815,
            "calmar": -0.48374470448166135,
            "maxDrawdown": 0.05832846308116363,
            "pessimisticDrawdown": 0.059661525771478194,
            "turnover": 5.891523861011935,
            "costDrag": 0.012036656963820329,
            "tradeCount": 1209,
            "timeInvested": 0.947945205479452,
            "averageExposure": 0.08877609930904327,
            "fees": "7.88"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "11.74512964",
            "fees": "1.74",
            "tradeCount": 443
          },
          "APT-USDT": {
            "netProfit": "5.75540298",
            "fees": "0.07",
            "tradeCount": 13
          },
          "ARB-USDT": {
            "netProfit": "-1.93728576",
            "fees": "0.09",
            "tradeCount": 22
          },
          "ATOM-USDT": {
            "netProfit": "-1.32671329",
            "fees": "0.11",
            "tradeCount": 36
          },
          "AVAX-USDT": {
            "netProfit": "16.20976870",
            "fees": "0.86",
            "tradeCount": 242
          },
          "BCH-USDT": {
            "netProfit": "-1.99830590",
            "fees": "0.25",
            "tradeCount": 64
          },
          "BLZ-USDT": {
            "netProfit": "3.87567444",
            "fees": "0.04",
            "tradeCount": 12
          },
          "BNB-USDT": {
            "netProfit": "88.42059581",
            "fees": "4.26",
            "tradeCount": 623
          },
          "BONK-USDT": {
            "netProfit": "-1.18738864",
            "fees": "0.04",
            "tradeCount": 11
          },
          "BTC-USDT": {
            "netProfit": "38.25645257",
            "fees": "4.86",
            "tradeCount": 661
          },
          "BTT-USDT": {
            "netProfit": "-3.06732604",
            "fees": "0.02",
            "tradeCount": 9
          },
          "CFX-USDT": {
            "netProfit": "-3.39524563",
            "fees": "0.04",
            "tradeCount": 29
          },
          "CHZ-USDT": {
            "netProfit": "-6.47298665",
            "fees": "0.11",
            "tradeCount": 51
          },
          "COMP-USDT": {
            "netProfit": "-2.86219915",
            "fees": "0.04",
            "tradeCount": 9
          },
          "DEXE-USDT": {
            "netProfit": "-0.19034153",
            "fees": "0.01",
            "tradeCount": 7
          },
          "DOGE-USDT": {
            "netProfit": "5.36361969",
            "fees": "2.24",
            "tradeCount": 497
          },
          "DOT-USDT": {
            "netProfit": "-9.08351521",
            "fees": "0.29",
            "tradeCount": 95
          },
          "DYDX-USDT": {
            "netProfit": "-5.73120431",
            "fees": "0.10",
            "tradeCount": 24
          },
          "ENA-USDT": {
            "netProfit": "-10.19803324",
            "fees": "0.23",
            "tradeCount": 74
          },
          "ENJ-USDT": {
            "netProfit": "1.00553524",
            "fees": "0.03",
            "tradeCount": 12
          },
          "EOS-USDT": {
            "netProfit": "0.90059905",
            "fees": "0.14",
            "tradeCount": 47
          },
          "ETC-USDT": {
            "netProfit": "-2.63913542",
            "fees": "0.12",
            "tradeCount": 51
          },
          "ETH-USDT": {
            "netProfit": "49.07749182",
            "fees": "3.38",
            "tradeCount": 634
          },
          "FET-USDT": {
            "netProfit": "-6.06961251",
            "fees": "0.10",
            "tradeCount": 36
          },
          "FIL-USDT": {
            "netProfit": "-2.52828716",
            "fees": "0.08",
            "tradeCount": 30
          },
          "FLOKI-USDT": {
            "netProfit": "-4.75768935",
            "fees": "0.11",
            "tradeCount": 38
          },
          "FTM-USDT": {
            "netProfit": "2.87599628",
            "fees": "0.24",
            "tradeCount": 94
          },
          "GALA-USDT": {
            "netProfit": "0.64972187",
            "fees": "0.07",
            "tradeCount": 19
          },
          "HBAR-USDT": {
            "netProfit": "-1.10826948",
            "fees": "0.04",
            "tradeCount": 19
          },
          "ICP-USDT": {
            "netProfit": "-0.61339175",
            "fees": "0.01",
            "tradeCount": 6
          },
          "INJ-USDT": {
            "netProfit": "-4.34487186",
            "fees": "0.15",
            "tradeCount": 43
          },
          "LINA-USDT": {
            "netProfit": "-0.32205473",
            "fees": "0.01",
            "tradeCount": 9
          },
          "LINK-USDT": {
            "netProfit": "22.47074040",
            "fees": "1.14",
            "tradeCount": 289
          },
          "LTC-USDT": {
            "netProfit": "-7.32986624",
            "fees": "0.85",
            "tradeCount": 212
          },
          "LUNA-USDT": {
            "netProfit": "-0.86492095",
            "fees": "0.18",
            "tradeCount": 89
          },
          "MANA-USDT": {
            "netProfit": "-2.25664523",
            "fees": "0.05",
            "tradeCount": 33
          },
          "MASK-USDT": {
            "netProfit": "-4.12449371",
            "fees": "0.04",
            "tradeCount": 19
          },
          "MATIC-USDT": {
            "netProfit": "-2.79203204",
            "fees": "0.84",
            "tradeCount": 238
          },
          "NEAR-USDT": {
            "netProfit": "-20.74151010",
            "fees": "0.44",
            "tradeCount": 145
          },
          "ONE-USDT": {
            "netProfit": "-3.05798223",
            "fees": "0.02",
            "tradeCount": 10
          },
          "OP-USDT": {
            "netProfit": "-1.48728951",
            "fees": "0.16",
            "tradeCount": 49
          },
          "PEOPLE-USDT": {
            "netProfit": "-2.63939216",
            "fees": "0.04",
            "tradeCount": 18
          },
          "PEPE-USDT": {
            "netProfit": "2.59900375",
            "fees": "0.56",
            "tradeCount": 184
          },
          "RNDR-USDT": {
            "netProfit": "2.39138200",
            "fees": "0.15",
            "tradeCount": 42
          },
          "RUNE-USDT": {
            "netProfit": "3.59314884",
            "fees": "0.27",
            "tradeCount": 69
          },
          "SAND-USDT": {
            "netProfit": "-5.22059948",
            "fees": "0.07",
            "tradeCount": 34
          },
          "SHIB-USDT": {
            "netProfit": "-4.49950372",
            "fees": "0.51",
            "tradeCount": 140
          },
          "SOL-USDT": {
            "netProfit": "57.29455899",
            "fees": "2.26",
            "tradeCount": 553
          },
          "SUI-USDT": {
            "netProfit": "10.33506893",
            "fees": "0.74",
            "tradeCount": 204
          },
          "TAO-USDT": {
            "netProfit": "-3.06247150",
            "fees": "0.11",
            "tradeCount": 27
          },
          "TFUEL-USDT": {
            "netProfit": "-1.44457967",
            "fees": "0.02",
            "tradeCount": 10
          },
          "THETA-USDT": {
            "netProfit": "-2.78771579",
            "fees": "0.08",
            "tradeCount": 31
          },
          "TON-USDT": {
            "netProfit": "-1.16649462",
            "fees": "0.04",
            "tradeCount": 11
          },
          "TRB-USDT": {
            "netProfit": "6.02683884",
            "fees": "0.04",
            "tradeCount": 23
          },
          "TRX-USDT": {
            "netProfit": "20.64255992",
            "fees": "2.96",
            "tradeCount": 286
          },
          "TUT-USDT": {
            "netProfit": "0.13206510",
            "fees": "0.00",
            "tradeCount": 4
          },
          "TWT-USDT": {
            "netProfit": "-0.77407739",
            "fees": "0.03",
            "tradeCount": 12
          },
          "UNI-USDT": {
            "netProfit": "10.14321072",
            "fees": "0.19",
            "tradeCount": 41
          },
          "VET-USDT": {
            "netProfit": "17.91083288",
            "fees": "0.14",
            "tradeCount": 60
          },
          "WIF-USDT": {
            "netProfit": "-3.14028957",
            "fees": "0.06",
            "tradeCount": 24
          },
          "WIN-USDT": {
            "netProfit": "-0.22509174",
            "fees": "0.01",
            "tradeCount": 7
          },
          "WLD-USDT": {
            "netProfit": "1.48144408",
            "fees": "0.12",
            "tradeCount": 44
          },
          "XLM-USDT": {
            "netProfit": "7.35640725",
            "fees": "0.04",
            "tradeCount": 31
          },
          "XRP-USDT": {
            "netProfit": "49.81274699",
            "fees": "2.75",
            "tradeCount": 611
          },
          "ZEC-USDT": {
            "netProfit": "21.53115178",
            "fees": "0.31",
            "tradeCount": 121
          },
          "ZIL-USDT": {
            "netProfit": "-0.40940085",
            "fees": "0.01",
            "tradeCount": 8
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.014948686025387237,
        "cagr": -0.008552999864418709,
        "sharpe": -0.10825864122091351,
        "sortino": -0.15180943480140285,
        "calmar": -0.10192377887708388,
        "maxDrawdown": 0.08391564714975192,
        "pessimisticDrawdown": 0.08443119093346822,
        "turnover": 5.577336594288367,
        "costDrag": 0.0113492367672251,
        "tradeCount": 2143,
        "timeInvested": 0.9671875,
        "averageExposure": 0.1014772730136494,
        "fees": "13.22"
      }
    }
  ],
  "baselines": [
    {
      "baseline": "hold-bitcoin",
      "fixedUniverse": [
        "BTC-USDT"
      ],
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "risk": {
          "maxPositionWeight": "1",
          "maxGrossExposure": "1",
          "maxDailyLoss": "1",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "1"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "Infinity",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.7042418197459202,
        "cagr": 0.09287608875657294,
        "sharpe": 0.44044777273219826,
        "sortino": 0.6438564000156636,
        "calmar": 0.12162181357916917,
        "maxDrawdown": 0.7636466356104423,
        "pessimisticDrawdown": 0.7681521096447175,
        "turnover": 0.08364134922434127,
        "costDrag": 0.00016720733718184958,
        "tradeCount": 1,
        "timeInvested": 1,
        "averageExposure": 0.9946343309714725,
        "fees": "0.99",
        "finalEquity": "1704.24",
        "drawdownLimitHitAt": "2021-01-22T00:35:00.000Z",
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 0,
        "frozenDays": 0,
        "haltedDays": 0,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.59549536478592,
            "cagr": 0.59549536478592,
            "sharpe": 0.980553757129829,
            "sortino": 1.4726303606753177,
            "calmar": 1.1209457447276323,
            "maxDrawdown": 0.5312436998729262,
            "pessimisticDrawdown": 0.5449077512846366,
            "turnover": 0.6056803742192561,
            "costDrag": 0.0012108150274438092,
            "tradeCount": 1,
            "timeInvested": 1,
            "averageExposure": 0.994858787002213,
            "fees": "0.99"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.6388365512906157,
            "cagr": -0.6388365512906157,
            "sharpe": -1.2910537935344188,
            "sortino": -1.698781687672135,
            "calmar": -0.9591463535682044,
            "maxDrawdown": 0.6660469999328297,
            "pessimisticDrawdown": 0.6724129620775064,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9907089701174892,
            "fees": "0.00"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 1.5343716566729189,
            "cagr": 1.5343716566729189,
            "sharpe": 2.346417012392905,
            "sortino": 4.11490996446283,
            "calmar": 7.72786242549719,
            "maxDrawdown": 0.19855059163714361,
            "pessimisticDrawdown": 0.211081313935105,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9916258143456317,
            "fees": "0.00"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 1.2063824282596491,
            "cagr": 1.2016170077806643,
            "sharpe": 1.7552213902766782,
            "sortino": 2.831155323009172,
            "calmar": 4.609564058118509,
            "maxDrawdown": 0.2606790995049388,
            "pessimisticDrawdown": 0.32838085060125694,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9962940858251962,
            "fees": "0.00"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.06318923535562382,
            "cagr": -0.06318923535562382,
            "sharpe": 0.05025492039315398,
            "sortino": 0.07191828452127348,
            "calmar": -0.1974719960998334,
            "maxDrawdown": 0.3199908675844753,
            "pessimisticDrawdown": 0.3531194805280679,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9976716750650276,
            "fees": "0.00"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.43541554758005674,
            "cagr": -0.43541554758005674,
            "sharpe": -0.9058040933960003,
            "sortino": -1.2160405566687085,
            "calmar": -0.7854793623575548,
            "maxDrawdown": 0.5543309836596994,
            "pessimisticDrawdown": 0.5774397223364129,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.996642106199699,
            "fees": "0.00"
          }
        },
        "byInstrument": {
          "BTC-USDT": {
            "netProfit": "704.24181975",
            "fees": "0.99",
            "tradeCount": 1
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.40064589466643896,
        "cagr": -0.2531900213873266,
        "sharpe": -0.42412958742443485,
        "sortino": -0.5830280697509882,
        "calmar": -0.3875040836022597,
        "maxDrawdown": 0.6533867179763836,
        "pessimisticDrawdown": 0.6713592389784847,
        "turnover": 0,
        "costDrag": 0,
        "tradeCount": 0,
        "timeInvested": 1,
        "averageExposure": 0.9971104154692545,
        "fees": "0.00"
      }
    },
    {
      "baseline": "hold-basket",
      "fixedUniverse": [
        "BTC-USDT",
        "ETH-USDT",
        "XRP-USDT",
        "LTC-USDT",
        "BCH-USDT",
        "LINK-USDT",
        "ADA-USDT",
        "BNB-USDT",
        "XLM-USDT",
        "EOS-USDT",
        "TRX-USDT",
        "VET-USDT"
      ],
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "risk": {
          "maxPositionWeight": "1",
          "maxGrossExposure": "1",
          "maxDailyLoss": "1",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "1"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "Infinity",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 1.8214428207566398,
        "cagr": 0.18862339895814362,
        "sharpe": 0.5968047162673102,
        "sortino": 0.8411093198414089,
        "calmar": 0.23638990281600356,
        "maxDrawdown": 0.7979334003320798,
        "pessimisticDrawdown": 0.8072122373012673,
        "turnover": 0.0491462089790269,
        "costDrag": 0.0001008693311577547,
        "tradeCount": 12,
        "timeInvested": 1,
        "averageExposure": 0.9957495968594045,
        "fees": "1.01",
        "finalEquity": "2821.44",
        "drawdownLimitHitAt": "2021-04-25T00:35:00.000Z",
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 0,
        "frozenDays": 7,
        "haltedDays": 8,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 2.82561193745574,
            "cagr": 2.82561193745574,
            "sharpe": 1.788283818364603,
            "sortino": 2.5843026164182055,
            "calmar": 4.439734413533093,
            "maxDrawdown": 0.636437154628614,
            "pessimisticDrawdown": 0.6571066333500482,
            "turnover": 0.255796903384159,
            "costDrag": 0.0005192065028824742,
            "tradeCount": 12,
            "timeInvested": 1,
            "averageExposure": 0.9975727692132297,
            "fees": "0.99"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.6330432373835143,
            "cagr": -0.6330432373835143,
            "sharpe": -1.036830180249111,
            "sortino": -1.341483473213644,
            "calmar": -0.9665379313789394,
            "maxDrawdown": 0.6549595384015243,
            "pessimisticDrawdown": 0.6708036917460503,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9960347726427624,
            "fees": "0.00"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.7135073091442332,
            "cagr": 0.7135073091442332,
            "sharpe": 1.447087992435399,
            "sortino": 2.1996639343896907,
            "calmar": 2.6463666804286734,
            "maxDrawdown": 0.26961770431173027,
            "pessimisticDrawdown": 0.2919299115301497,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9955559067215197,
            "fees": "0.00"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 1.0520119704434867,
            "cagr": 1.04798579207768,
            "sharpe": 1.599221951213146,
            "sortino": 2.4086956722326502,
            "calmar": 3.1648766350039446,
            "maxDrawdown": 0.33113006064338235,
            "pessimisticDrawdown": 0.40772523000490635,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9974157166122842,
            "fees": "0.00"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.04067285538570642,
            "cagr": -0.04067285538570642,
            "sharpe": 0.19478191495088404,
            "sortino": 0.27313524985496607,
            "calmar": -0.11226651589127476,
            "maxDrawdown": 0.3622883908243515,
            "pessimisticDrawdown": 0.4042583404375444,
            "turnover": 0,
            "costDrag": 0.0000043617470802926,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9960165724667758,
            "fees": "0.02"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.40416932346604195,
            "cagr": -0.40416932346604195,
            "sharpe": -1.0903102306691126,
            "sortino": -1.4093053402657185,
            "calmar": -0.793536586848242,
            "maxDrawdown": 0.5093266399616384,
            "pessimisticDrawdown": 0.5292199097988093,
            "turnover": 0,
            "costDrag": 0,
            "tradeCount": 0,
            "timeInvested": 1,
            "averageExposure": 0.9918972787882132,
            "fees": "0.00"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "-25.26263420",
            "fees": "0.08",
            "tradeCount": 1
          },
          "BCH-USDT": {
            "netProfit": "-37.84519324",
            "fees": "0.08",
            "tradeCount": 1
          },
          "BNB-USDT": {
            "netProfit": "948.19854573",
            "fees": "0.08",
            "tradeCount": 1
          },
          "BTC-USDT": {
            "netProfit": "58.67998393",
            "fees": "0.08",
            "tradeCount": 1
          },
          "EOS-USDT": {
            "netProfit": "-60.20348963",
            "fees": "0.11",
            "tradeCount": 1
          },
          "ETH-USDT": {
            "netProfit": "97.60049459",
            "fees": "0.08",
            "tradeCount": 1
          },
          "LINK-USDT": {
            "netProfit": "-27.71238334",
            "fees": "0.08",
            "tradeCount": 1
          },
          "LTC-USDT": {
            "netProfit": "-55.93992334",
            "fees": "0.08",
            "tradeCount": 1
          },
          "TRX-USDT": {
            "netProfit": "806.30556256",
            "fees": "0.08",
            "tradeCount": 1
          },
          "VET-USDT": {
            "netProfit": "-65.44988430",
            "fees": "0.08",
            "tradeCount": 1
          },
          "XLM-USDT": {
            "netProfit": "-13.64143248",
            "fees": "0.08",
            "tradeCount": 1
          },
          "XRP-USDT": {
            "netProfit": "196.71317448",
            "fees": "0.08",
            "tradeCount": 1
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.32012661007668886,
        "cagr": -0.19752480225676183,
        "sharpe": -0.282181400589875,
        "sortino": -0.38328682774661604,
        "calmar": -0.31103473870422066,
        "maxDrawdown": 0.6350570456523784,
        "pessimisticDrawdown": 0.6498528533266406,
        "turnover": 0,
        "costDrag": 0.0000028799383300698392,
        "tradeCount": 0,
        "timeInvested": 1,
        "averageExposure": 0.9933446651393198,
        "fees": "0.02"
      }
    },
    {
      "baseline": "volatility-basket",
      "fixedUniverse": null,
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "1",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.2899680644357501,
        "cagr": 0.04332932622722918,
        "sharpe": 0.31787327394542647,
        "sortino": 0.4465261538321781,
        "calmar": 0.12328636494126638,
        "maxDrawdown": 0.3514527032074575,
        "pessimisticDrawdown": 0.3636656273743354,
        "turnover": 1.7232798967891627,
        "costDrag": 0.003557746148175398,
        "tradeCount": 1074,
        "timeInvested": 1,
        "averageExposure": 0.2967835883746935,
        "fees": "13.74",
        "finalEquity": "1289.97",
        "drawdownLimitHitAt": "2022-05-10T00:35:00.000Z",
        "blockedOrders": 0,
        "rejectedOrders": 8,
        "changesDelayedByMinimum": 5,
        "frozenDays": 7,
        "haltedDays": 16,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.3642473330564402,
            "cagr": 0.3642473330564402,
            "sharpe": 1.8326688136690392,
            "sortino": 2.663070031631061,
            "calmar": 3.053713749058283,
            "maxDrawdown": 0.11928011692935145,
            "pessimisticDrawdown": 0.12306077153979043,
            "turnover": 1.7721103222753498,
            "costDrag": 0.003568758160418956,
            "tradeCount": 242,
            "timeInvested": 1,
            "averageExposure": 0.1826930610763778,
            "fees": "2.34"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.2945077390687544,
            "cagr": -0.2945077390687544,
            "sharpe": -1.6396105831519336,
            "sortino": -2.0595358060962883,
            "calmar": -0.976301530749883,
            "maxDrawdown": 0.30165653724064867,
            "pessimisticDrawdown": 0.3053293582819898,
            "turnover": 1.576121119497942,
            "costDrag": 0.003323522084809794,
            "tradeCount": 171,
            "timeInvested": 1,
            "averageExposure": 0.23835808553275073,
            "fees": "1.78"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.34313759677280853,
            "cagr": 0.34313759677280853,
            "sharpe": 1.6783096303670262,
            "sortino": 2.629843505848455,
            "calmar": 2.9444907492825987,
            "maxDrawdown": 0.11653546436048788,
            "pessimisticDrawdown": 0.13317216214837924,
            "turnover": 2.1084380096788613,
            "costDrag": 0.004369431983765513,
            "tradeCount": 170,
            "timeInvested": 1,
            "averageExposure": 0.3519561854446377,
            "fees": "2.23"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.2461980213399655,
            "cagr": 0.24544883443814225,
            "sharpe": 1.2498498163485567,
            "sortino": 1.8844554527854454,
            "calmar": 1.5170843000747034,
            "maxDrawdown": 0.1617898454463315,
            "pessimisticDrawdown": 0.192280379202358,
            "turnover": 2.027518975622839,
            "costDrag": 0.004136411352307248,
            "tradeCount": 187,
            "timeInvested": 1,
            "averageExposure": 0.3011418715589827,
            "fees": "2.84"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": -0.041646330096835604,
            "cagr": -0.041646330096835604,
            "sharpe": -0.12378904321959544,
            "sortino": -0.17225272709704725,
            "calmar": -0.25704592762624195,
            "maxDrawdown": 0.1620190231427884,
            "pessimisticDrawdown": 0.16562505812839537,
            "turnover": 1.2989058568508256,
            "costDrag": 0.002663169505937522,
            "tradeCount": 158,
            "timeInvested": 1,
            "averageExposure": 0.32374630095300483,
            "fees": "2.11"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.16447352144977534,
            "cagr": -0.16447352144977534,
            "sharpe": -0.8285252986478376,
            "sortino": -1.1145118130947296,
            "calmar": -0.684216518292342,
            "maxDrawdown": 0.24038227235475995,
            "pessimisticDrawdown": 0.2557324446943331,
            "turnover": 1.693939577963872,
            "costDrag": 0.003582802034102604,
            "tradeCount": 146,
            "timeInvested": 1,
            "averageExposure": 0.38279408518052876,
            "fees": "2.43"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "-22.54408843",
            "fees": "0.94",
            "tradeCount": 73
          },
          "APT-USDT": {
            "netProfit": "12.57837340",
            "fees": "0.07",
            "tradeCount": 3
          },
          "ARB-USDT": {
            "netProfit": "-19.49500452",
            "fees": "0.17",
            "tradeCount": 8
          },
          "ATOM-USDT": {
            "netProfit": "-0.37984321",
            "fees": "0.11",
            "tradeCount": 6
          },
          "AVAX-USDT": {
            "netProfit": "-27.26224291",
            "fees": "0.84",
            "tradeCount": 52
          },
          "BCH-USDT": {
            "netProfit": "11.15636115",
            "fees": "0.21",
            "tradeCount": 13
          },
          "BLZ-USDT": {
            "netProfit": "9.14697719",
            "fees": "0.03",
            "tradeCount": 3
          },
          "BNB-USDT": {
            "netProfit": "141.59952632",
            "fees": "0.77",
            "tradeCount": 64
          },
          "BONK-USDT": {
            "netProfit": "-3.52095895",
            "fees": "0.06",
            "tradeCount": 3
          },
          "BTC-USDT": {
            "netProfit": "45.57635178",
            "fees": "0.54",
            "tradeCount": 42
          },
          "BTT-USDT": {
            "netProfit": "-6.03083678",
            "fees": "0.02",
            "tradeCount": 3
          },
          "CFX-USDT": {
            "netProfit": "-4.34342673",
            "fees": "0.03",
            "tradeCount": 4
          },
          "CHZ-USDT": {
            "netProfit": "-7.24094600",
            "fees": "0.08",
            "tradeCount": 10
          },
          "COMP-USDT": {
            "netProfit": "-6.05808779",
            "fees": "0.03",
            "tradeCount": 2
          },
          "DEXE-USDT": {
            "netProfit": "-1.51363950",
            "fees": "0.01",
            "tradeCount": 2
          },
          "DOGE-USDT": {
            "netProfit": "-6.89376470",
            "fees": "0.68",
            "tradeCount": 64
          },
          "DOT-USDT": {
            "netProfit": "-33.98680872",
            "fees": "0.13",
            "tradeCount": 13
          },
          "DYDX-USDT": {
            "netProfit": "-3.99597662",
            "fees": "0.08",
            "tradeCount": 4
          },
          "ENA-USDT": {
            "netProfit": "-31.84286892",
            "fees": "0.20",
            "tradeCount": 17
          },
          "ENJ-USDT": {
            "netProfit": "1.03466656",
            "fees": "0.02",
            "tradeCount": 2
          },
          "EOS-USDT": {
            "netProfit": "16.80014927",
            "fees": "0.15",
            "tradeCount": 13
          },
          "ETC-USDT": {
            "netProfit": "-8.49615521",
            "fees": "0.10",
            "tradeCount": 9
          },
          "ETH-USDT": {
            "netProfit": "58.14495036",
            "fees": "0.49",
            "tradeCount": 49
          },
          "FET-USDT": {
            "netProfit": "-1.88027813",
            "fees": "0.10",
            "tradeCount": 8
          },
          "FIL-USDT": {
            "netProfit": "-5.96870389",
            "fees": "0.08",
            "tradeCount": 5
          },
          "FLOKI-USDT": {
            "netProfit": "-7.29653780",
            "fees": "0.06",
            "tradeCount": 5
          },
          "FTM-USDT": {
            "netProfit": "-11.70316482",
            "fees": "0.26",
            "tradeCount": 26
          },
          "GALA-USDT": {
            "netProfit": "2.30938900",
            "fees": "0.08",
            "tradeCount": 5
          },
          "HBAR-USDT": {
            "netProfit": "-1.16105846",
            "fees": "0.05",
            "tradeCount": 5
          },
          "ICP-USDT": {
            "netProfit": "-4.88248376",
            "fees": "0.04",
            "tradeCount": 2
          },
          "INJ-USDT": {
            "netProfit": "1.77577074",
            "fees": "0.10",
            "tradeCount": 8
          },
          "LINA-USDT": {
            "netProfit": "-0.77998863",
            "fees": "0.02",
            "tradeCount": 2
          },
          "LINK-USDT": {
            "netProfit": "42.80792423",
            "fees": "0.66",
            "tradeCount": 43
          },
          "LTC-USDT": {
            "netProfit": "10.77626945",
            "fees": "0.51",
            "tradeCount": 37
          },
          "LUNA-USDT": {
            "netProfit": "-23.11252315",
            "fees": "0.14",
            "tradeCount": 16
          },
          "MANA-USDT": {
            "netProfit": "-1.49250063",
            "fees": "0.10",
            "tradeCount": 6
          },
          "MASK-USDT": {
            "netProfit": "-6.86549119",
            "fees": "0.04",
            "tradeCount": 4
          },
          "MATIC-USDT": {
            "netProfit": "8.62304273",
            "fees": "0.28",
            "tradeCount": 26
          },
          "NEAR-USDT": {
            "netProfit": "-50.30597686",
            "fees": "0.38",
            "tradeCount": 27
          },
          "ONE-USDT": {
            "netProfit": "-1.53315626",
            "fees": "0.02",
            "tradeCount": 2
          },
          "OP-USDT": {
            "netProfit": "3.70606981",
            "fees": "0.17",
            "tradeCount": 9
          },
          "PEOPLE-USDT": {
            "netProfit": "-0.46046857",
            "fees": "0.04",
            "tradeCount": 4
          },
          "PEPE-USDT": {
            "netProfit": "10.82212746",
            "fees": "0.32",
            "tradeCount": 29
          },
          "RNDR-USDT": {
            "netProfit": "0.25387988",
            "fees": "0.18",
            "tradeCount": 12
          },
          "RUNE-USDT": {
            "netProfit": "-4.32671372",
            "fees": "0.24",
            "tradeCount": 17
          },
          "SAND-USDT": {
            "netProfit": "-10.36509573",
            "fees": "0.09",
            "tradeCount": 8
          },
          "SHIB-USDT": {
            "netProfit": "-17.48294841",
            "fees": "0.38",
            "tradeCount": 24
          },
          "SOL-USDT": {
            "netProfit": "35.54514675",
            "fees": "0.51",
            "tradeCount": 63
          },
          "SUI-USDT": {
            "netProfit": "-15.28220477",
            "fees": "0.35",
            "tradeCount": 35
          },
          "TAO-USDT": {
            "netProfit": "-6.33924134",
            "fees": "0.12",
            "tradeCount": 5
          },
          "TFUEL-USDT": {
            "netProfit": "-0.20369134",
            "fees": "0.04",
            "tradeCount": 4
          },
          "THETA-USDT": {
            "netProfit": "1.21586559",
            "fees": "0.10",
            "tradeCount": 8
          },
          "TON-USDT": {
            "netProfit": "-7.28343737",
            "fees": "0.05",
            "tradeCount": 1
          },
          "TRB-USDT": {
            "netProfit": "7.82217889",
            "fees": "0.03",
            "tradeCount": 4
          },
          "TRX-USDT": {
            "netProfit": "58.86948491",
            "fees": "0.84",
            "tradeCount": 28
          },
          "TUT-USDT": {
            "netProfit": "-1.08523191",
            "fees": "0.01",
            "tradeCount": 2
          },
          "TWT-USDT": {
            "netProfit": "2.56318520",
            "fees": "0.03",
            "tradeCount": 2
          },
          "UNI-USDT": {
            "netProfit": "14.58654031",
            "fees": "0.13",
            "tradeCount": 8
          },
          "VET-USDT": {
            "netProfit": "19.40519919",
            "fees": "0.16",
            "tradeCount": 15
          },
          "WIF-USDT": {
            "netProfit": "2.71611278",
            "fees": "0.04",
            "tradeCount": 3
          },
          "WIN-USDT": {
            "netProfit": "-2.96067752",
            "fees": "0.01",
            "tradeCount": 2
          },
          "WLD-USDT": {
            "netProfit": "-13.21326509",
            "fees": "0.21",
            "tradeCount": 14
          },
          "XLM-USDT": {
            "netProfit": "19.12002809",
            "fees": "0.05",
            "tradeCount": 6
          },
          "XRP-USDT": {
            "netProfit": "93.04045582",
            "fees": "0.77",
            "tradeCount": 62
          },
          "ZEC-USDT": {
            "netProfit": "39.79980706",
            "fees": "0.15",
            "tradeCount": 21
          },
          "ZIL-USDT": {
            "netProfit": "-2.23828113",
            "fees": "0.02",
            "tradeCount": 2
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": -0.14177489148414935,
        "cagr": -0.08350110930704524,
        "sharpe": -0.3555674185919541,
        "sortino": -0.4874925217104996,
        "calmar": -0.2577299932277043,
        "maxDrawdown": 0.32398677492406586,
        "pessimisticDrawdown": 0.3376474875839901,
        "turnover": 1.5032526446796584,
        "costDrag": 0.0031400181919621828,
        "tradeCount": 257,
        "timeInvested": 1,
        "averageExposure": 0.3663110748755643,
        "fees": "4.02"
      }
    },
    {
      "baseline": "single-model",
      "fixedUniverse": null,
      "orderMinimum": "5",
      "costPerSide": 0.002,
      "delayDays": 0,
      "config": {
        "id": "trend-basket-backtest",
        "mode": "paper",
        "risk": {
          "maxPositionWeight": "0.2",
          "maxGrossExposure": "1",
          "maxDailyLoss": "1",
          "maxDrawdown": "0.2",
          "maxQuoteAgeMs": 30000,
          "maxUnpricedWeight": "0.2"
        },
        "execution": {
          "cashBuffer": "0.01",
          "minTradeWeight": "0",
          "driftBand": "0.2",
          "planTtlMs": 3600000,
          "missingCandleGraceMs": 2100000,
          "unknownOrderGraceMs": 120000
        },
        "paper": {
          "initialCash": "1000",
          "feeRate": "0.001",
          "slippageRate": "0.001"
        }
      },
      "result": {
        "firstDay": "2021-01-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.59784241281077,
        "cagr": 0.08120200292576785,
        "sharpe": 0.8995758362104314,
        "sortino": 1.3570339310623138,
        "calmar": 0.6748784323152546,
        "maxDrawdown": 0.12032093342677178,
        "pessimisticDrawdown": 0.12223196785315352,
        "turnover": 5.4395870531661075,
        "costDrag": 0.011018123052182454,
        "tradeCount": 1428,
        "timeInvested": 0.6900958466453674,
        "averageExposure": 0.10105950510133939,
        "fees": "44.49",
        "finalEquity": "1597.84",
        "drawdownLimitHitAt": null,
        "blockedOrders": 0,
        "rejectedOrders": 0,
        "changesDelayedByMinimum": 1,
        "frozenDays": 7,
        "haltedDays": 9,
        "byYear": {
          "2021": {
            "firstDay": "2021-01-01",
            "lastDay": "2021-12-31",
            "netReturn": 0.20389633209163005,
            "cagr": 0.20389633209163005,
            "sharpe": 1.7751793522586736,
            "sortino": 2.689473955627702,
            "calmar": 3.6517390067018676,
            "maxDrawdown": 0.05583540656038905,
            "pessimisticDrawdown": 0.06691400309828603,
            "turnover": 3.636543002301925,
            "costDrag": 0.007311604813398232,
            "tradeCount": 277,
            "timeInvested": 0.7232876712328767,
            "averageExposure": 0.07574942784066946,
            "fees": "4.32"
          },
          "2022": {
            "firstDay": "2022-01-01",
            "lastDay": "2022-12-31",
            "netReturn": -0.06867505110819394,
            "cagr": -0.06867505110819394,
            "sharpe": -0.961180455818244,
            "sortino": -1.2170697495736842,
            "calmar": -0.7236079201439622,
            "maxDrawdown": 0.09490643924202902,
            "pessimisticDrawdown": 0.09576419741232522,
            "turnover": 3.5724854422647,
            "costDrag": 0.0072323054208384505,
            "tradeCount": 182,
            "timeInvested": 0.5643835616438356,
            "averageExposure": 0.05488128950649451,
            "fees": "4.22"
          },
          "2023": {
            "firstDay": "2023-01-01",
            "lastDay": "2023-12-31",
            "netReturn": 0.21466031437359212,
            "cagr": 0.21466031437359212,
            "sharpe": 1.8734067219840411,
            "sortino": 2.888648842058945,
            "calmar": 3.48649333778254,
            "maxDrawdown": 0.06156911646649501,
            "pessimisticDrawdown": 0.06243898281151159,
            "turnover": 7.057305300454811,
            "costDrag": 0.014216275482847053,
            "tradeCount": 274,
            "timeInvested": 0.7315068493150685,
            "averageExposure": 0.14378034207829993,
            "fees": "8.44"
          },
          "2024": {
            "firstDay": "2024-01-01",
            "lastDay": "2024-12-31",
            "netReturn": 0.15024303366330094,
            "cagr": 0.14980321815301578,
            "sharpe": 1.4382732793122879,
            "sortino": 2.297922042068357,
            "calmar": 1.5609232717991612,
            "maxDrawdown": 0.09597090443808212,
            "pessimisticDrawdown": 0.09739345339125029,
            "turnover": 6.138287191190773,
            "costDrag": 0.01242632148864625,
            "tradeCount": 277,
            "timeInvested": 0.7377049180327869,
            "averageExposure": 0.11975565311241962,
            "fees": "8.84"
          },
          "2025": {
            "firstDay": "2025-01-01",
            "lastDay": "2025-12-31",
            "netReturn": 0.03068638419706793,
            "cagr": 0.03068638419706793,
            "sharpe": 0.44490687434599024,
            "sortino": 0.660763594835018,
            "calmar": 0.5900021064441253,
            "maxDrawdown": 0.05201063498232444,
            "pessimisticDrawdown": 0.06310218977132974,
            "turnover": 4.754664822242451,
            "costDrag": 0.009633407532587053,
            "tradeCount": 187,
            "timeInvested": 0.7095890410958904,
            "averageExposure": 0.09483174225575158,
            "fees": "7.52"
          },
          "2026": {
            "firstDay": "2026-01-01",
            "lastDay": "2026-12-31",
            "netReturn": -0.010370521451672055,
            "cagr": -0.010370521451672055,
            "sharpe": -0.0911235282384781,
            "sortino": -0.1439639165438174,
            "calmar": -0.17102331702433718,
            "maxDrawdown": 0.060638055863437006,
            "pessimisticDrawdown": 0.0638131143913521,
            "turnover": 7.003385372822643,
            "costDrag": 0.014291941833440989,
            "tradeCount": 231,
            "timeInvested": 0.673972602739726,
            "averageExposure": 0.11730735349108243,
            "fees": "11.15"
          }
        },
        "byInstrument": {
          "ADA-USDT": {
            "netProfit": "9.67803406",
            "fees": "2.15",
            "tradeCount": 80
          },
          "APT-USDT": {
            "netProfit": "8.27363990",
            "fees": "0.07",
            "tradeCount": 3
          },
          "ARB-USDT": {
            "netProfit": "-5.85350527",
            "fees": "0.14",
            "tradeCount": 4
          },
          "ATOM-USDT": {
            "netProfit": "-4.52576016",
            "fees": "0.08",
            "tradeCount": 4
          },
          "AVAX-USDT": {
            "netProfit": "32.18774491",
            "fees": "1.22",
            "tradeCount": 52
          },
          "BCH-USDT": {
            "netProfit": "-0.12976297",
            "fees": "0.30",
            "tradeCount": 15
          },
          "BLZ-USDT": {
            "netProfit": "7.07900761",
            "fees": "0.03",
            "tradeCount": 3
          },
          "BNB-USDT": {
            "netProfit": "53.72602559",
            "fees": "6.00",
            "tradeCount": 123
          },
          "BTC-USDT": {
            "netProfit": "35.12747734",
            "fees": "6.36",
            "tradeCount": 127
          },
          "CFX-USDT": {
            "netProfit": "-3.61379462",
            "fees": "0.05",
            "tradeCount": 6
          },
          "CHZ-USDT": {
            "netProfit": "-4.09755506",
            "fees": "0.11",
            "tradeCount": 9
          },
          "DEXE-USDT": {
            "netProfit": "-1.19903715",
            "fees": "0.02",
            "tradeCount": 2
          },
          "DOGE-USDT": {
            "netProfit": "52.12247082",
            "fees": "2.41",
            "tradeCount": 79
          },
          "DOT-USDT": {
            "netProfit": "-5.81668854",
            "fees": "0.26",
            "tradeCount": 14
          },
          "DYDX-USDT": {
            "netProfit": "-5.45511313",
            "fees": "0.08",
            "tradeCount": 4
          },
          "ENA-USDT": {
            "netProfit": "-8.54207106",
            "fees": "0.22",
            "tradeCount": 10
          },
          "ENJ-USDT": {
            "netProfit": "-1.08773416",
            "fees": "0.04",
            "tradeCount": 4
          },
          "EOS-USDT": {
            "netProfit": "2.88301410",
            "fees": "0.20",
            "tradeCount": 13
          },
          "ETC-USDT": {
            "netProfit": "-6.13656173",
            "fees": "0.16",
            "tradeCount": 9
          },
          "ETH-USDT": {
            "netProfit": "60.48500715",
            "fees": "4.43",
            "tradeCount": 120
          },
          "FET-USDT": {
            "netProfit": "-3.39967438",
            "fees": "0.12",
            "tradeCount": 6
          },
          "FIL-USDT": {
            "netProfit": "-3.94519264",
            "fees": "0.07",
            "tradeCount": 4
          },
          "FLOKI-USDT": {
            "netProfit": "2.25305227",
            "fees": "0.17",
            "tradeCount": 9
          },
          "FTM-USDT": {
            "netProfit": "-1.73493113",
            "fees": "0.29",
            "tradeCount": 16
          },
          "GALA-USDT": {
            "netProfit": "1.52819987",
            "fees": "0.14",
            "tradeCount": 7
          },
          "HBAR-USDT": {
            "netProfit": "-0.00597401",
            "fees": "0.03",
            "tradeCount": 2
          },
          "INJ-USDT": {
            "netProfit": "-10.56464145",
            "fees": "0.21",
            "tradeCount": 10
          },
          "LINK-USDT": {
            "netProfit": "14.45808950",
            "fees": "1.59",
            "tradeCount": 60
          },
          "LTC-USDT": {
            "netProfit": "-0.12540644",
            "fees": "0.94",
            "tradeCount": 39
          },
          "LUNA-USDT": {
            "netProfit": "-3.42752853",
            "fees": "0.23",
            "tradeCount": 16
          },
          "MANA-USDT": {
            "netProfit": "-2.63868920",
            "fees": "0.07",
            "tradeCount": 6
          },
          "MASK-USDT": {
            "netProfit": "-4.36327421",
            "fees": "0.04",
            "tradeCount": 4
          },
          "MATIC-USDT": {
            "netProfit": "13.39642161",
            "fees": "1.10",
            "tradeCount": 47
          },
          "NEAR-USDT": {
            "netProfit": "-18.54814379",
            "fees": "0.56",
            "tradeCount": 24
          },
          "ONE-USDT": {
            "netProfit": "-1.47082228",
            "fees": "0.02",
            "tradeCount": 2
          },
          "OP-USDT": {
            "netProfit": "-0.08829332",
            "fees": "0.18",
            "tradeCount": 9
          },
          "PEOPLE-USDT": {
            "netProfit": "0.69346369",
            "fees": "0.03",
            "tradeCount": 2
          },
          "PEPE-USDT": {
            "netProfit": "14.14825514",
            "fees": "0.74",
            "tradeCount": 33
          },
          "RNDR-USDT": {
            "netProfit": "11.13113585",
            "fees": "0.11",
            "tradeCount": 6
          },
          "RUNE-USDT": {
            "netProfit": "8.15985076",
            "fees": "0.29",
            "tradeCount": 16
          },
          "SAND-USDT": {
            "netProfit": "-6.77276852",
            "fees": "0.11",
            "tradeCount": 8
          },
          "SHIB-USDT": {
            "netProfit": "0.07209233",
            "fees": "0.61",
            "tradeCount": 27
          },
          "SOL-USDT": {
            "netProfit": "88.35681119",
            "fees": "3.09",
            "tradeCount": 110
          },
          "SUI-USDT": {
            "netProfit": "20.55513606",
            "fees": "1.01",
            "tradeCount": 40
          },
          "TAO-USDT": {
            "netProfit": "-0.13590665",
            "fees": "0.13",
            "tradeCount": 4
          },
          "THETA-USDT": {
            "netProfit": "-5.07552254",
            "fees": "0.10",
            "tradeCount": 7
          },
          "TRB-USDT": {
            "netProfit": "7.07658056",
            "fees": "0.05",
            "tradeCount": 6
          },
          "TRX-USDT": {
            "netProfit": "28.71089310",
            "fees": "3.94",
            "tradeCount": 53
          },
          "TWT-USDT": {
            "netProfit": "-2.54616710",
            "fees": "0.07",
            "tradeCount": 4
          },
          "UNI-USDT": {
            "netProfit": "20.69370322",
            "fees": "0.25",
            "tradeCount": 10
          },
          "VET-USDT": {
            "netProfit": "22.52009098",
            "fees": "0.18",
            "tradeCount": 14
          },
          "WIF-USDT": {
            "netProfit": "2.34877037",
            "fees": "0.04",
            "tradeCount": 2
          },
          "WLD-USDT": {
            "netProfit": "1.36539377",
            "fees": "0.18",
            "tradeCount": 9
          },
          "XLM-USDT": {
            "netProfit": "9.12474903",
            "fees": "0.05",
            "tradeCount": 6
          },
          "XRP-USDT": {
            "netProfit": "127.31149185",
            "fees": "2.98",
            "tradeCount": 103
          },
          "ZEC-USDT": {
            "netProfit": "53.67633023",
            "fees": "0.45",
            "tradeCount": 26
          }
        }
      },
      "recent": {
        "firstDay": "2025-04-01",
        "lastDay": "2026-12-31",
        "netReturn": 0.06778468077160782,
        "cagr": 0.03811293418121431,
        "sharpe": 0.5038020612400242,
        "sortino": 0.788095702771796,
        "calmar": 0.4154430654601359,
        "maxDrawdown": 0.09174045097852634,
        "pessimisticDrawdown": 0.09518146961099172,
        "turnover": 6.129310213937943,
        "costDrag": 0.012477536968828288,
        "tradeCount": 371,
        "timeInvested": 0.6984375,
        "averageExposure": 0.11557690479438927,
        "fees": "17.14"
      }
    }
  ],
  "randomTiming": {
    "draws": 1000,
    "beaten": 983,
    "simplifiedSharpe": 0.667910627851744,
    "engineSharpe": 0.6483947672390787,
    "sharpeGap": 0.019515860612665303,
    "note": "The draws are shifted copies of one strategy and overlap, so they are correlated. The number of beaten draws is a fixed hurdle and gives no significance level."
  },
  "bootstrap": {
    "draws": 1000,
    "blockDays": 20,
    "confidence": 0.95,
    "sharpe": {
      "measured": 0.6483947672390787,
      "low": -0.24115376495748408,
      "high": 1.5783814596846553
    },
    "sharpeDifference": {
      "measured": 0.33052149329365227,
      "low": -0.1641077839638497,
      "high": 0.8259674257222142
    }
  },
  "deflatedSharpe": {
    "dailySharpe": 0.03393853324552472,
    "dayCount": 2191,
    "skewness": -0.08122342112025634,
    "kurtosis": 10.90230922817646,
    "observedVariance": 0.0000576374853358454,
    "usedVariance": 0.00045662100456621003,
    "trials": [
      {
        "count": 3,
        "luckySharpe": 0.34815597765341716,
        "probability": 0.7683361364039716
      },
      {
        "count": 10,
        "luckySharpe": 0.6428270646917049,
        "probability": 0.5054254274653165
      },
      {
        "count": 50,
        "luckySharpe": 0.9292968464664599,
        "probability": 0.24631068429123493
      },
      {
        "count": 100,
        "luckySharpe": 1.0331143049924951,
        "probability": 0.1736766991979216
      }
    ]
  },
  "verdict": {
    "criteria": [
      {
        "criterion": "drawdown",
        "needs": "all",
        "checks": [
          {
            "measure": "maxDrawdown",
            "value": 0.15949371263822365,
            "needed": "<",
            "threshold": 0.2,
            "holds": true
          }
        ],
        "result": "holds"
      },
      {
        "criterion": "volatility-basket-sharpe",
        "needs": "all",
        "checks": [
          {
            "measure": "sharpe",
            "value": 0.6483947672390787,
            "needed": ">",
            "threshold": 0.31787327394542647,
            "holds": true
          }
        ],
        "result": "holds"
      },
      {
        "criterion": "random-timing",
        "needs": "all",
        "checks": [
          {
            "measure": "beatenDraws",
            "value": 983,
            "needed": ">=",
            "threshold": 950,
            "holds": true
          }
        ],
        "result": "holds"
      },
      {
        "criterion": "recent-period",
        "needs": "any",
        "checks": [
          {
            "measure": "netReturn",
            "value": -0.011618853900346005,
            "needed": ">=",
            "threshold": -0.14177489148414935,
            "holds": true
          },
          {
            "measure": "maxDrawdown",
            "value": 0.08560304201026515,
            "needed": "<",
            "threshold": 0.32398677492406586,
            "holds": true
          }
        ],
        "result": "holds"
      },
      {
        "criterion": "profit",
        "needs": "all",
        "checks": [
          {
            "measure": "netProfit",
            "value": 336.79720263,
            "needed": ">",
            "threshold": 0,
            "holds": true
          },
          {
            "measure": "largestInstrumentShare",
            "value": 0.27926498381083065,
            "needed": "<=",
            "threshold": 0.5,
            "holds": true
          }
        ],
        "result": "holds"
      },
      {
        "criterion": "delay",
        "needs": "all",
        "checks": [
          {
            "measure": "sharpe",
            "value": 0.6483947672390787,
            "needed": ">",
            "threshold": 0,
            "holds": true
          },
          {
            "measure": "delayedSharpe",
            "value": 0.6285507293445258,
            "needed": ">=",
            "threshold": 0.32419738361953937,
            "holds": true
          }
        ],
        "result": "holds"
      }
    ],
    "missingDelistedPairs": [],
    "outcome": "pass"
  }
}
```

</details>

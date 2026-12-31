# Crypto Bot Edge

A crypto trading bot for Cloudflare Workers. Strategies return target portfolios, and one shared engine turns them into risk-checked orders in backtest and paper mode.

**Status:** scaffold. It trades simulated funds on made-up prices. There is no exchange connection and no live mode yet.

## Layout

| Path | Contents |
|---|---|
| `packages/core` | Strategy interface, trade planner, risk layer, account engine. No Cloudflare APIs. |
| `packages/exchanges` | Paper exchange and synthetic market data |
| `apps/bot` | Worker: HTTP API, cron watchdog, one Durable Object per trading account |
| `apps/backtest` | Local backtest command |

Terms are defined in [GLOSSARY.md](GLOSSARY.md) and decisions in [docs/adr](docs/adr).

## Commands

Requires Node.js 22.19 or later and pnpm.

```sh
pnpm install
pnpm check           # format, lint, types
pnpm test
pnpm backtest --from 2025-01-01 --days 365 --seed 1
pnpm deploy:dry-run  # build and validate without uploading
pnpm dev             # copy apps/bot/.dev.vars.example to apps/bot/.dev.vars and set a token first
```

## API

Every request needs `Authorization: Bearer <API_TOKEN>`. The token is a Workers secret of at least 32 characters.

| Request | Effect |
|---|---|
| `GET /accounts` | List trading account ids |
| `GET /accounts/:id/status` | Equity, positions, risk state, latest cycle, recent orders |
| `POST /accounts/:id/engage-kill-switch` | Cancel and block opening orders |
| `POST /accounts/:id/release-kill-switch` | Allow opening orders again |
| `POST /accounts/:id/flatten` | Engage the kill switch and close every position |

Trading accounts and their risk limits are configured in `apps/bot/src/accounts.ts`. A new account starts within 15 minutes of a deploy, on the next cron run.

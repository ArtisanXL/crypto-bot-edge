# Contributing

Bug reports, fixes, tests, documentation, and well-supported strategy ideas are welcome. One person maintains this project, so reviews can take a while. Contributions are released under the [MIT license](LICENSE).

## Before you start

- **Vulnerabilities:** report them privately, as described in [SECURITY.md](SECURITY.md).
- **Bugs and ideas:** search the [open issues](https://github.com/ArtisanXL/crypto-bot-edge/issues) first, then open one with the matching form.
- **Larger changes:** agree on the approach in an issue before you write code. This covers new strategies, exchanges, dependencies, and anything that touches orders or risk limits.

Read [GLOSSARY.md](GLOSSARY.md) for the project's terms and [docs/adr](docs/adr) for decisions already made. If your change contradicts a decision, say so in the issue.

## Set up

You need Git, the pnpm version named in `package.json`, and Node.js 22.19 or later in the 22 line, 24.11 or later in the 24 line, or any version from 26 on.

```sh
git clone https://github.com/ArtisanXL/crypto-bot-edge.git
cd crypto-bot-edge
pnpm install
pnpm check
pnpm test
```

No exchange account, API key, or Cloudflare account is needed. See the [README](README.md#run-the-worker-locally) to run the Worker locally.

## Make the change

1. Create a branch from `main`. Outside contributors work in a fork.
2. Keep the change to one goal.
3. Add or update tests, and update the docs when behavior changes.
4. Run everything that CI runs:

   ```sh
   pnpm format
   pnpm check
   pnpm test
   pnpm deploy:dry-run
   ```

5. Open a pull request against `main` and fill in the template.

To test one package, use `pnpm --filter @crypto-bot-edge/core test`. CI skips pull requests that change only documentation.

## Project rules

The full list is in [CLAUDE.md](CLAUDE.md) and applies to people and coding agents alike. These come up most often:

**Safety**

- Never commit API keys, tokens, or account data. Use placeholders in example files.
- Every order goes through the risk layer in `packages/core/src/risk.ts`. Strategies cannot bypass it.
- Do not loosen a risk limit or weaken the kill switch as a side effect of another change.
- Live trading must stay off by default.

**Code**

- `packages/core` must not import Cloudflare APIs, so that backtests and the Worker run the same code.
- Use `Decimal` for prices, quantities, fees, and balances. Floating point is fine for indicators.
- Store times in UTC, and make units clear in names or doc comments.
- Write in English. Use doc comments on symbols where a name is not enough, and leave out inline comments.
- Add a dependency only when it is clearly needed and runs on the Workers runtime.

**Tests**

- Changes to orders, position sizing, profit and loss, or risk need tests that include failure cases.
- Tests are deterministic. They never call a real exchange or need credentials.

## Add a strategy

1. Implement the `Strategy` interface from `packages/core/src/strategy.ts` in `packages/core/src/strategies`. It receives closed candles and returns target weights, never orders.
2. Add its configuration schema and factory in `packages/core/src/config.ts`, and export it from `packages/core/src/index.ts`.
3. Test its decisions, including flat and extreme prices, and the first run without saved state, missed candles, and gaps in the history.
4. List every setting that can change a decision in `parameters`, and change `version` whenever the same input could give a different decision. Either change discards the saved state.
5. Set `history` to the candles needed with saved state, and to those needed to rebuild it.

When you report results:

- Include fees, slippage, and spread, plus funding for perpetuals.
- Evaluate on data that you did not use for tuning, and say how many variants you tried.
- Give net return, maximum drawdown, Sharpe ratio, trade count, exposure, the period, and a buy-and-hold comparison.
- Say so plainly if the edge disappears after costs. That is still a useful result.

The built-in backtest uses made-up prices, so it can show that a strategy runs correctly but not that it makes money.

## Dependency updates

Dependabot opens grouped pull requests for npm packages every week and for GitHub Actions every month.

It skips new versions of `vite`, `vitest`, `vite-plus`, and `@voidzero-dev/*`, because these must move together. Update them by hand in both the `catalog` and `overrides` sections of `pnpm-workspace.yaml` and in every `package.json` that names `vite-plus`. Security updates are not skipped.

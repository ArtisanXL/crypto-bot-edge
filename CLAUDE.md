## Agent skills

### Issue tracker

Issues and specs live in this repo's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Commands

- `pnpm check` verifies formatting, lint and types; `pnpm format` fixes formatting. `pnpm test` runs all tests; add `--filter <package>` as in `pnpm --filter @crypto-bot-edge/core test` for one package.
- `pnpm deploy:dry-run` validates the Worker bundle. Never deploy without `--mode paper`.

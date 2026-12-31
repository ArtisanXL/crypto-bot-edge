# Security policy

## Reporting a vulnerability

[Report it privately on GitHub](https://github.com/ArtisanXL/crypto-bot-edge/security/advisories/new). Please do not open a public issue or pull request for it.

Include the affected file or endpoint, the steps to reproduce the problem, and what an attacker could do with it. Never include real API tokens or exchange keys, even your own.

One person maintains this project, so there is no guaranteed response time. You can follow the status in the advisory.

## Supported versions

Only the latest commit on `main` gets fixes. There are no releases yet.

## What matters most

- Requests that reach the bot's HTTP API without a valid token
- Orders that skip the risk layer, exceed a limit, or are submitted twice
- Ways to release the kill switch or to stop it from working
- Secrets that end up in logs, responses, or the repository
- Workflows or dependencies that let someone else's code run with repository access

## Running your own copy

- Generate a random `API_TOKEN` of at least 32 characters and store it as a Workers secret. Keep the local one in `apps/bot/.dev.vars`, which Git ignores.
- If a token or key was ever committed or pasted somewhere public, rotate it. Deleting it is not enough.

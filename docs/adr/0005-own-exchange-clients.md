# Write our own exchange clients

We write a thin client for each exchange with `fetch` and Web Crypto instead of using `ccxt`. `ccxt` would add exchanges faster, but its npm package is about 72 MB unpacked, and order submission needs exact control over timeouts, unknown outcomes and idempotent retries.

## Consequences

Every new exchange costs more work. All clients implement the same interfaces in `packages/core`. OKX is the first.

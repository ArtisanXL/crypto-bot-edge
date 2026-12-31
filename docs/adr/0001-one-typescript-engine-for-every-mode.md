# One TypeScript engine for every mode

Backtest, paper and live run the same strategy, planning, risk and execution code from `packages/core`, which must not import Cloudflare APIs. Python has better research libraries, but a second implementation of a strategy would let backtest results drift from what the bot does.

## Consequences

`packages/core` reaches the outside world only through interfaces for market data, the exchange, storage and the clock. Research that needs Python may explore ideas, but a result counts only after it is reproduced on this engine.

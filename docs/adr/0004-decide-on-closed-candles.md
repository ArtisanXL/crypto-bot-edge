# Decide on closed candles

Each strategy chooses its candle interval and decides once per closed candle. A Durable Object alarm drives the work by polling, so the bot needs no permanent WebSocket connection. This avoids the duration charges and reconnect handling of an outbound socket, and it matches how backtests see data.

A decision waits for missing candles until 35 minutes after the candle closes, which is configurable. Then it freezes only the instruments that still miss their newest candle and decides the others. If more than half of the universe is missing, it decides nothing and tries again on the next tick.

## Consequences

The bot does not react to prices between candles, apart from a periodic equity check for the daily loss limit and the drawdown limit. Protection between checks must come from protective stops on the exchange. Tick-driven strategies need a new decision to add streaming data.

## Amendment: changed strategies and stored state

A candle is decided once per trading account, whatever strategy version or configuration decided it. After a change of the interval, a candle that closed before the last decision counts as decided. A change takes effect at the next candle, so a deploy never trades the same candle twice.

Stored strategy state is bound to the strategy id, version, candle interval and parameters that wrote it. After a change of any of them the strategy starts without state and rebuilds it from a long candle history. With usable state it gets a short history, extended for each instrument by the candles that its state has missed. State from another writer is ignored and never migrated.

Executed counts are not part of the strategy state. They describe what the account last traded to, so they survive a change.

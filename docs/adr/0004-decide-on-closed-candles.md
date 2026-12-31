# Decide on closed candles

Each strategy chooses its candle interval and decides once per closed candle. A Durable Object alarm drives the work by polling, so the bot needs no permanent WebSocket connection. This avoids the duration charges and reconnect handling of an outbound socket, and it matches how backtests see data.

## Consequences

The bot does not react to prices between candles, apart from a periodic equity check for the daily loss limit. Protection between checks must come from protective stops on the exchange. Tick-driven strategies need a new decision to add streaming data.

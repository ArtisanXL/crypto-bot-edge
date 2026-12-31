# Decide on closed candles

Each strategy chooses its candle interval and decides once per closed candle. A Durable Object alarm drives the work by polling, so the bot needs no permanent WebSocket connection. This avoids the duration charges and reconnect handling of an outbound socket, and it matches how backtests see data.

A decision waits for missing candles until 35 minutes after the candle closes, which is configurable. Then it freezes only the instruments that still miss their newest candle and decides the others. If more than half of the universe is missing, it decides nothing and tries again on the next tick.

## Consequences

The bot does not react to prices between candles, apart from a periodic equity check for the daily loss limit and the drawdown limit. Protection between checks must come from protective stops on the exchange. Tick-driven strategies need a new decision to add streaming data.

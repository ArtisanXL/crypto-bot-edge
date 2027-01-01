# Decide on closed candles

Each strategy chooses its candle interval and decides once per closed candle. A Durable Object alarm drives the work by polling, so the bot needs no permanent WebSocket connection. This avoids the duration charges and reconnect handling of an outbound socket, and it matches how backtests see data.

A decision waits for missing candles until 35 minutes after the candle closes, which is configurable. Then it freezes only the instruments that still miss their newest candle and decides the others. If more than half of the universe is missing, it decides nothing and tries again on the next tick.

## Consequences

The bot does not react to prices between candles, apart from a periodic equity check for the daily loss limit and the drawdown limit. Protection between checks must come from protective stops on the exchange. Tick-driven strategies need a new decision to add streaming data.

## Amendment: changed strategies and stored state

A candle is decided once per trading account, whatever strategy version or configuration decided it. After a change of the interval, a candle that closed before the last decision counts as decided. A change takes effect at the next candle, so a deploy never trades the same candle twice.

Stored strategy state is bound to the strategy id, version, candle interval and parameters that wrote it. After a change of any of them the strategy starts without state and rebuilds it from a long candle history. With usable state it gets a short history, extended for each instrument by the candles that its state has missed. State from another writer is ignored and never migrated.

Executed counts are not part of the strategy state. They describe what the account last traded to, so they survive a change.

## Amendment: waiting for late data

A decision waits for everything that it needs, not only for candles. Until 35 minutes after the candle closes, it is postponed while:

- a reselection that is due has failed,
- an instrument of the universe has no newest candle, or
- an instrument of the universe, or a held one, has no fresh quote. A quote above the maximum spread counts as none, if the account sets that limit.

Each tick tries again. Nothing is saved as decided, and one event per decision records why it was postponed first. An instrument that the market data reports as not live is not waited for, because its data will not arrive.

After the 35 minutes, the rules above apply. A missing quote then no longer delays anything: its instrument is not bought, and the others are decided. A failed request or an invalid answer for the candles of one instrument counts as a missing candle of that instrument alone.

An account can also set an earliest decision time after the close, so that its fills fall into a known window. Before that time a tick decides nothing, not even an older candle that is still undecided.

Waiting costs up to 35 minutes of delay for every instrument, exits included, when only one of them has no data. We accept this, because deciding without that data would cost the instrument a whole day.

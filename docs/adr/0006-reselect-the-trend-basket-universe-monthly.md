# Reselect the trend basket universe monthly

The trend basket rebuilds its universe every month from the 12 most liquid eligible coins, using only data available at that moment. A fixed list would be simpler and is what the engine supports today, but choosing it now would favor past winners in a backtest, and it would go stale in paper trading.

## Consequences

The `Strategy` interface must stop assuming a fixed universe. A backtest needs price and volume history for coins that were later delisted, or its results carry survivorship bias.

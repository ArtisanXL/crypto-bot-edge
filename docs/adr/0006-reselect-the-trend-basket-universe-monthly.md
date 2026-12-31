# Reselect the trend basket universe monthly

The trend basket rebuilds its universe every month from the 12 most liquid eligible coins, using only data available at that moment. A fixed list would be simpler and is what the engine supports today, but choosing it now would favor past winners in a backtest, and it would go stale in paper trading.

## Consequences

The `Strategy` interface no longer assumes a fixed universe. A backtest needs price and volume history for coins that were later delisted, or its results carry survivorship bias.

## Amendment: how the engine reselects

A strategy declares either fixed instruments or a monthly rule. The engine applies the rule in the first decision on a candle that closes in a newer UTC month than the stored universe, with data from before the start of that month even when it runs late. Candidates come from a universe source, separate from market data.

- The universe is saved together with its cycle. Instruments that left it are closed in that cycle, and entrants start with an executed count of 0. A fixed universe is never stored.
- A reselection fails when the source fails or returns invalid data, or when the candidate list or the resulting universe is empty or less than half its previous size. The old universe is kept and traded, an event is recorded, and the next cycle retries. A real change of that size is therefore refused too, until the owner looks at the event.
- An instrument that the exchange calls unknown or suspended is only left out itself.
- Without any stored universe, a failure records a cycle without orders, so that the retry also waits for the next cycle.
- A changed rule or exclusion list takes effect at the next monthly reselection.

A delisted instrument leaves the universe for good once it is settled, also a fixed one. Its slot stays empty until a later reselection, and it no longer counts as missing data. A coin that is listed again needs a new instrument id.

# Strategies output target portfolios

A strategy returns target weights, not orders or buy and sell signals. The engine compares them with actual positions and plans the difference. This fits multi-coin strategies such as the trend basket, and it self-corrects after partial fills, rejections and restarts because each cycle starts from real positions.

## Consequences

Strategies that depend on order placement itself, such as market making, do not fit this interface.

## Amendment: model changes and drift

Targets alone cannot tell a change of mind from drift. A trend basket must trade the first at once and ignore small amounts of the second, or fees eat the return. A strategy may therefore also return the number of long trend models per instrument. It still returns no orders.

- The engine stores an executed count per instrument: the number of long models last traded to. While the current count differs, the change is pending, and the planner trades to the current target regardless of the drift band.
- The executed count changes only when an order that reaches the target fills completely, or when the position is already within one lot of the target. It is saved together with that order or cycle. Blocked, expired, partial and below-minimum orders leave the change pending.
- Without a pending change, a gap trades only when it is above the drift band, a fraction of the target. The band defaults to 0, which trades every gap as before. A zero target always closes.
- When an order is still unresolved while the next cycle is planned, the position is uncertain. The executed count becomes unknown, which keeps the change pending for one more cycle, and a late fill of the older order does not set it.

A strategy that returns no counts has no pending changes, and only the band applies.

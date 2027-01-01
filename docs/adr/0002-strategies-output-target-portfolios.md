# Strategies output target portfolios

A strategy returns target weights, not orders or buy and sell signals. The engine compares them with actual positions and plans the difference. This fits multi-coin strategies such as the trend basket, and it self-corrects after partial fills, rejections and restarts because each cycle starts from real positions.

## Consequences

Strategies that depend on order placement itself, such as market making, do not fit this interface.

## Amendment: model changes and drift

Targets alone cannot tell a change of mind from drift. A trend basket must trade the first at once and ignore small amounts of the second, or fees eat the return. A strategy may therefore also return the number of long trend models per instrument. It still returns no orders.

- The engine stores an executed count per instrument: the number of long models last traded to. While the current count differs, the change is pending, and the planner trades to the current target regardless of the drift band.
- The executed count changes only when an order that reaches the target fills completely, or when the position is already within one lot of the target. It is saved together with that order or cycle. Blocked, expired, partial and below-minimum orders leave the change pending.
- Without a pending change, a gap trades only when it is above the drift band, a fraction of the target. The band defaults to 0, which trades every gap as before. A zero target always closes.
- When an order is still unresolved while the next cycle is planned, the position is uncertain. The executed count becomes unknown, which keeps the change pending for one more cycle, and a late fill of the older order does not set it. The sale of a flatten is the exception: whenever it fills completely, it sets the count to 0.

A strategy that returns no counts has no pending changes, and only the band applies.

## Amendment: small positions and short cash

A small account often cannot trade exactly to its targets, because of the exchange minimum or because of missing cash. The planner handles both, for every strategy. The minimum is a value in the quote asset and, where the exchange has one, also a quantity in the base asset. A trade below either is below the minimum.

- A position with a zero target that is below the minimum is dust. A sale is valued after spread and slippage, as the exchange would value it. Dust gets no order, is recorded once, and is closed in the first cycle in which it is above the minimum.
- A reduction that would leave less than the minimum closes the whole position, whatever the smallest trade weight is. This counts as traded. A reduction that is itself below the minimum waits.
- Buys that exceed the available cash shrink by one factor, instead of filling in alphabetical order until the cash is gone. Available cash includes the expected proceeds of a sale only when its instrument has a fresh quote, of any spread, and excludes the cash buffer. The buys may pay their own costs from that buffer.
- When a scaled buy falls below the minimum, the smallest such buy is dropped, ties by instrument id, and the rest are scaled again. Scaled and dropped buys leave their change pending.

# Strategies output target portfolios

A strategy returns target weights, not orders or buy and sell signals. The engine compares them with actual positions and plans the difference. This fits multi-coin strategies such as the trend basket, and it self-corrects after partial fills, rejections and restarts because each cycle starts from real positions.

## Consequences

Strategies that depend on order placement itself, such as market making, do not fit this interface.

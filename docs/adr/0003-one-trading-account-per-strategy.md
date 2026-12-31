# One trading account per strategy

Each strategy trades its own trading account (a sub-account on OKX), and one Durable Object owns that account's orders, risk state and kill switch. Two strategies on one exchange account would net each other's positions, which makes profit attribution and per-strategy limits unreliable.

## Consequences

Capital is split between strategies, so unused cash in one cannot fund another. Risk limits apply per trading account; there is no limit across accounts yet.

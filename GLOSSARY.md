# Crypto Bot Edge

An automated crypto trading bot for a single owner. It turns strategy decisions into risk-checked orders on one or more exchanges.

## Language

### Deciding

**Strategy**:
A rule that turns closed candles into a target portfolio. It never creates orders.
_Avoid_: Bot, algorithm, signal

**Universe**:
The set of instruments a strategy may hold at one decision. It is either fixed or set by reselection.
_Avoid_: Watchlist, symbols

**Reselection**:
The scheduled rebuild of a universe by a written rule that uses only data available at that moment.
_Avoid_: Rebalance, coin picking

**Strategy state**:
What a strategy remembers between decisions. Only the strategy, version and parameters that wrote it may use it, and it can be rebuilt from closed candles.
_Avoid_: Memory, cache

**Trend basket**:
A long-only strategy that holds a basket of coins, each only while its trend models are long. Also called "trend bucket" by the owner.
_Avoid_: Trend-strength buckets

**Trend model**:
One breakout rule with one lookback, applied to one instrument. It is either long or flat, and a trend basket combines several per instrument.
_Avoid_: Signal, indicator

**Target portfolio**:
The weights, as fractions of equity, that a strategy wants to hold. Whatever is not listed is held as cash.
_Avoid_: Signal, allocation

**Executed count**:
The number of long trend models that an instrument was last traded to. It is stored, starts at 0 for an instrument that enters the universe, and is unknown while an unresolved order makes the position uncertain.
_Avoid_: Filled count, position count

**Pending change**:
A difference between the current number of long trend models and the executed count. It trades to the current target in every cycle until an order fills completely or the position is already on target.
_Avoid_: Unresolved order, open signal

**Drift band**:
The largest gap between a position and its target, as a fraction of the target, that is left alone while no change is pending.
_Avoid_: Threshold, tolerance

**Available cash**:
The cash that the buys of one cycle may use: cash on the account plus the expected net proceeds of sales that can execute now, less the cash buffer.
_Avoid_: Balance, free margin

**Closed candle**:
A candle whose full interval has passed in UTC. It is the only price history a strategy may see.
_Avoid_: Bar, current candle

**Cycle**:
One decision, for one closed candle, together with the orders planned from it. A flatten has a cycle each time it plans sales.
_Avoid_: Run, rebalance job

**Postponed decision**:
A decision that waits for late data: a due reselection, a newest candle or a fresh quote. The next tick tries again, until a deadline after the candle closes.
_Avoid_: Skipped cycle, delayed decision (which is a backtest setting)

**Frozen instrument**:
An instrument whose newest closed candle is missing. Its position is kept and it gets no orders, while the others are decided as usual.
_Avoid_: Paused, skipped

### Trading

**Trading account**:
One isolated pool of funds on one exchange, traded by exactly one strategy. On OKX it is a sub-account.
_Avoid_: Account (when it could mean the owner's login), wallet, portfolio

**Instrument**:
One tradable market on an exchange, either spot or perpetual.
_Avoid_: Coin, pair, symbol

**Opening order**:
An order that creates or enlarges a position.
_Avoid_: Entry, buy

**Reducing order**:
An order that shrinks a position and cannot reverse it.
_Avoid_: Exit, sell

**Unresolved order**:
An order whose final outcome on the exchange is not known yet.
_Avoid_: Pending order, failed order

**Dust**:
A position with a zero target that is too small for the exchange to accept a sell order.
_Avoid_: Leftover, residue

**Halted instrument**:
An instrument that cannot be traded in a backtest because its newest daily candle or its trades in the fill window are missing. It keeps its last price. After eight missing daily candles in a row it counts as delisted.
_Avoid_: Frozen (which is the engine's response to a missing candle), suspended

**Settlement**:
The forced close of a position in a delisted instrument at a loss, made by the simulated exchange and not by an order.
_Avoid_: Liquidation, sale

### Watching

**Tick**:
One periodic check of a trading account. It marks the account to market, sends orders that wait, and makes a decision when one is due.
_Avoid_: Cycle, which is one decision

**Good tick**:
A tick that finished without an error and had fresh quotes for at least 80% of the value of the holdings or, without holdings, for at least half of the universe. A quote above the maximum spread counts as not fresh. While the universe is empty, a loaded price list is enough.
_Avoid_: Successful tick, healthy tick

**Waiting account**:
A trading account without a start day. It reads and measures market data, but makes no decision and no order.
_Avoid_: Paused, disabled

### Protecting

**Risk layer**:
The single check that every order passes immediately before submission.
_Avoid_: Risk manager, validator

**Daily loss limit**:
The largest fall in equity allowed since the start of the UTC day. Once hit, opening orders stay blocked until the next UTC day.
_Avoid_: Stop loss

**Drawdown limit**:
The largest fall from peak equity allowed before the kill switch engages.
_Avoid_: Daily loss limit, stop loss

**Maximum unpriced weight**:
The largest share of equity that may sit in positions without a fresh quote before every opening order is refused.
_Avoid_: Stale limit

**Maximum spread**:
The widest gap between bid and ask, as a fraction of the mid price, at which a quote may back an opening order or value a position. Reducing orders still fill above it. An account without the setting has no such limit.
_Avoid_: Slippage limit

**Kill switch**:
A state that cancels and blocks opening orders. The owner or the drawdown limit engages it, and only the owner releases it. Positions and protective stops stay in place.
_Avoid_: Emergency stop, pause

**Flatten**:
An owner command that engages the kill switch and then closes every position. It stays open until only dust is left, or until the owner releases the kill switch.
_Avoid_: Kill, liquidate, panic sell

**Protective stop**:
A reducing order that rests on the exchange and works while the bot is down.
_Avoid_: Stop loss (when it means the daily loss limit)

### Modes

**Backtest**:
A strategy run over recorded prices with a simulated clock.

**Variant**:
A version of a strategy, or of the settings it runs with, that a backtest runs next to the others. The primary variant alone decides the outcome, and the informational ones only add context.
_Avoid_: Baseline, which is a different strategy to compare with

**Baseline**:
A different strategy that a backtest runs next to the primary variant, to show whether the primary's rules add anything. It has no daily loss limit and does not count as a variant tried.
_Avoid_: Variant, benchmark

**Random timing**:
A comparison of the primary variant with versions of itself whose long models are shifted in time, all coins by the same number of days. It shows whether the timing adds anything beyond the exposure.
_Avoid_: Significance test

**Registration**:
The committed file that fixes the period, costs, seed and criteria of a backtest before its first run on real prices.
_Avoid_: Configuration, settings

**Criterion**:
One registered condition that the primary variant must meet. All criteria must hold for a pass.
_Avoid_: Kill criterion, target, metric

**Outcome**:
The conclusion of a backtest report: pass, fail or inconclusive. It is inconclusive when only missing delisted coins stand between the strategy and a pass.
_Avoid_: Result, which is what one run measured

**Paper**:
Trading in real time with simulated funds in our own simulator, including fees and slippage.
_Avoid_: Demo, testnet

**Exchange demo**:
The exchange's own simulated environment, used only to test the connection to it.
_Avoid_: Paper

**Live**:
Trading real funds.
_Avoid_: Production

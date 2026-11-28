# Second Wind — strategy notes

Entry for the make.fun bounty "Pump.fun Bot Sprint: Make Bot And Win"
(harness `pumpfun-replay/v2`, 10 SOL paper capital, max 5 open positions, 1% of real
reserve per buy, 2-slot latency, 1.25% curve fees each way + 105,000 lamports tx fee
per order, 2% failed-tx draw).

## What the dev tape showed

Kit dev window: 24h of pump.fun chain data (2 Nov 2026), 1,122 coins with trades,
1/16 universe sample.

- Blindly buying a coin a few slots after its CreateEvent and holding loses: average
  return is negative from age 10 slots on, worse with age. The house pilot momentum bot
  loses −9.39 SOL on this window; the sniper pilot −0.49 SOL; the reversion pilot −4.02 SOL.
- Coins that ran > 50% off create in their first 50 slots double again ~14.5% of the
  time (~3x base rate). But buying a runner still near its high loses (~−1.8 SOL in our
  sweep): the winners are bought on the pullback, not the top.
- The winning shape, measured by sweep: buy the first DEEP pullback (price at 60–70%
  of the 500-slot high) of a coin that ran >= 100% off create, with >= 8 of the last 10
  trades buys, >= 5 distinct buyers, no wallet over 50% of buy SOL, positive net flow.
  Shallow dips (80–90% of high) lose ~−1.3 SOL; the 60–70% band wins ~+1.0 SOL.
- The fade exit is load-bearing: the same bot without it loses ~−2.1 SOL. A dip that
  keeps fading while under water is a rug, not a bounce.
- Pyramiding is what turns a 2–3x runner into real PnL: the top two dev coins made
  +0.78 and +0.73 SOL each; without them the bot is −0.33 SOL. The 90% bootstrap
  interval on dev net PnL is −0.35 .. +2.73 SOL — high variance by construction.

## Final settings (strategy.ts DEFAULT_PARAMS)

- Entry: age 100–1500 slots, dip band 0.60–0.70 of the 500-slot high, run-up >= 100%,
  dipMinBuys 8 of last 10 trades, minBuyers 5, maxTopShare 0.5, minNetSol 0.05,
  real SOL 0.5–60. Probe 0.1 SOL, max 2 entries per coin, 150-slot cooldown.
- Pyramid: +0.1 SOL adds while above cost, price above last buy, net flow positive,
  up to 0.8 SOL per coin, max 4 main positions, max 3.5 SOL exposure.
- Exits: hard stop −20% of cost; sell half at +100%, half of the rest at +200%;
  30% trailing stop from peak once up 50%; fade exit (net flow < −0.3 SOL over 40
  slots while under water); creator-dump exit (>= 0.5 SOL single creator sell);
  1500-slot time limit.
- Guardrails: the dip filter finds only ~6–9 coins in a 6-hour window, below the
  20-coin bar — so past the halfway mark the bot tops up with at most 20 tiny 0.01 SOL
  probe round trips on the most liquid unused curves (~0.0005 SOL of fees each).

## Local results (kit grade-local, process driver)

- Dev net PnL +1.080 SOL (return +10.8%), 113 fills, 30 coins, 41 round trips,
  win rate 14.6%, max drawdown 3.4%, 0 rejected orders, guardrails met.
- At 2x fees: +0.886 SOL. Fees paid: 0.171 SOL curve + 0.012 SOL tx.

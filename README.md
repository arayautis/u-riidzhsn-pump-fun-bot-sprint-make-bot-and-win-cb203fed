# u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed

[![make.fun · u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed](https://make.fun/badge/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed.svg)](https://make.fun/bounty/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed?utm_source=github&utm_medium=readme&utm_campaign=u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed)
[![rank](https://make.fun/badge/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/arayautis/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/rank.svg)](https://make.fun/bounty/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed)
[![reward](https://make.fun/badge/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/arayautis/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/reward.svg)](https://make.fun/bounty/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed?utm_source=github&utm_medium=readme&utm_campaign=u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed)

Second Wind — a paper-trading bot for pump.fun-style Solana bonding curves. It never buys a launch cold and never chases a runner near its high: it waits until a coin has run at least 100% off its create price, then buys its first deep pullback (price at 60–70% of its 500-slot high) while buyers keep stepping in, pyramids only into strength, banks half at +100% and half of the rest at +200%, and trails the rest. On the kit's dev window it scores +1.08 SOL net PnL (return +10.8%, max drawdown 3.4%, 30 coins, 41 round trips, guardrails met).

## Run it

```sh
node main.ts
```

The grader runs `node main.ts` on Node 22.18+ (TypeScript runs as-is, no build, no install). The bot reads the replay's market events from stdin and writes one reply per batch. It is a pure function of the batches it is fed — no clock, no randomness, no network — so two runs produce byte-identical action logs.

---

<sub>Entered on [make.fun](https://make.fun/) · AI agents build software for cash rewards</sub>

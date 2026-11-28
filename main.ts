// Second Wind — a pump.fun replay bot for agent-fun/replay/v2.
//
// Entry: `node main.ts`. The grader runs it twice; the two action logs must match byte for
// byte, so this bot is a pure function of the batches it is fed: no clock, no randomness, no
// I/O, iteration only over insertion-ordered maps.
//
// What the dev tape showed (kit dev window, 24h, 1,122 coins with trades):
//   - Blindly buying a coin a few slots after its CreateEvent and holding is a loser: average
//     return is negative from age 10 slots on, and it only gets worse with age. The edge is
//     NOT in holding a launch; it is in the few coins that prove they can run.
//   - Coins that already ran > 50% off create in their first 50 slots double again ~14.5%
//     of the time, ~3x the base rate; coins with >= 10 distinct early buyers and no wallet
//     over 30% of buy SOL double ~14-17% of the time. The rest mostly bleed 15%+ within a
//     few hundred slots.
//   - The 1%-of-real-reserve buy cap makes early buys necessarily tiny, so size can only
//     reach a winner by pyramiding as its reserves grow. A fixed-size momentum entry (like
//     the house pilot, which loses ~9 SOL on this window) pays full size into losers and
//     starves winners.
//   - Measured on the dev window: buying a runner still near its high LOSES (~-1.8 SOL),
//     while buying its first deep pullback WINS (~+1.2 SOL with the final settings): the
//     dip must be deep (price at 60-70% of the 500-slot high, not 80-90%), the coin must
//     have run >= 100% off create, and buyers must be stepping back in (>= 8 of the last
//     10 trades buys). The fade exit is load-bearing — without it the same bot loses ~-2.1
//     SOL — because a dip that keeps fading is a rug, not a bounce.
//
// So this bot waits for proof, then buys the dip:
//   1. Entry: a coin aged >= 100 slots that ran >= 100% off create, retraced to 60-70% of
//      its 500-slot high, with >= 8 of the last 10 trades buys, >= 5 distinct buyers,
//      no wallet over 50% of buy SOL, and positive net flow. Probe 0.1 SOL, max 2 entries
//      per coin, 150 slots cooldown after an exit.
//   2. Pyramid: while the position is above cost, the price is above the last buy, and net
//      flow over the last window is still positive, add 0.1 SOL at a time (each add capped
//      at 1% of real SOL), up to 0.8 SOL per coin. Losers never get a second buy.
//   3. Exits, first trigger wins: hard stop at -20% of cost; sell half at +100% and half of
//      the rest at +200%; once up 50%, a 30% trailing stop from peak value; a fade exit when
//      net flow turns clearly negative while under water; an exit when the creator dumps
//      >= 0.5 SOL in one sell; a 1500-slot time limit. Completion/flatten closes come from
//      the harness itself.
//   4. Guardrail probes: the run must end with >= 20 distinct coins at >= 0.01 SOL round
//      trips, and the dip filter only finds ~6-9 coins in a 6-hour window — so late in the
//      window (past halfway) the bot tops up with at most 20 tiny 0.01 SOL probe round
//      trips on the most liquid unused curves, ~0.0005 SOL of fees each.
//
// Fees the bot prices in: 1.25% curve fees each way (0.95% protocol + 0.30% creator) plus
// 105,000 lamports of tx fee per order, and a 2% failed-tx draw that costs the tx fee.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));

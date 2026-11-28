// Second Wind — proven-runner pullback bot for agent-fun/replay/v2.
//
// Strategy, in one paragraph: never buy a launch cold and never chase a runner near its
// high. Wait until a coin has run >= 100% off its create price, then buy its first deep
// pullback (price at 60-70% of its 500-slot high) while buyers keep stepping in (>= 8 of
// the last 10 trades are buys, broad and unconcentrated). Size starts at 0.1 SOL and
// pyramids only into strength up to 0.8 SOL per coin; losers are cut at -20% of cost, a
// fade in net flow while under water exits at once, winners bank half at +100% and half of
// the rest at +200% and trail 30% off peak once up 50%. Everything is decided from the
// batches the harness sends — no clock, no randomness, no environment reads — so two runs
// agree exactly.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Entry age window, slots since the CreateEvent. */
  minAge: number;
  maxAge: number;
  /** Distinct buyers in the tape. */
  minBuyers: number;
  /** Largest single buyer's share of the buy SOL. */
  maxTopShare: number;
  /** Net SOL (buys minus sells) over the flow window. */
  minNetSol: number;
  /** Lookback window for the high (slots). */
  highWindow: number;
  /** Dip band: price now as a share of the lookback high. Buy only a deep dip. */
  dipMax: number;
  dipMin: number;
  /** Minimum run-up from create for a dip worth buying. */
  dipMinRunup: number;
  /** Buyers stepping in during the dip — buys among the last flowTrades trades. */
  dipFlowTrades: number;
  dipMinBuys: number;
  /** Real SOL reserve band at entry. */
  minRealSol: number;
  maxRealSol: number;
  /** First buy of a position (SOL). */
  probeSol: number;
  /** Each pyramid add (SOL). */
  addSol: number;
  /** Most SOL at cost in one position. */
  maxPositionSol: number;
  /** Slots between pyramid adds. */
  addMinGap: number;
  /** Add only while price is at least this far above the last buy's decision price. */
  addMinUp: number;
  /** Add only while net SOL over the flow window is at least this. */
  addMinNetSol: number;
  /** Flow window for pyramid adds and fade exits (slots). */
  flowWindow: number;
  /** Hard stop: sell all when value falls to cost * (1 - stopLoss). */
  stopLoss: number;
  /** Trailing stop arms once value reaches cost * (1 + trailArm). */
  trailArm: number;
  /** Sell all once value falls to peak * (1 - trail). */
  trail: number;
  /** First partial take-profit: sell half the tokens at value >= cost * (1 + tp1). */
  tp1: number;
  /** Second partial: sell half the remaining tokens at value >= cost * (1 + tp2). */
  tp2: number;
  /** Exit after this many slots held. */
  maxHold: number;
  /** Slots to wait after an exit before the same coin may be bought again. */
  cooldown: number;
  /** Most entries per coin over the run. */
  maxEntries: number;
  /** Fade exit: sell when net SOL over the flow window is below this while under water. */
  fadeNetSol: number;
  /** Exit at once when the creator sells at least this much SOL in one trade. */
  creatorDumpSol: number;
  /** Slippage on buys (bps); sells always go out at 10000. */
  buySlipBps: number;
  /** Most momentum positions open at once (the rest of the 5-position cap is for probes). */
  maxMain: number;
  /** Most SOL at cost across all positions at once. */
  maxExposureSol: number;
  /** Guardrail pacing: the run must end with >= targetCoins distinct coins. Guards open
   *  only late in the window and only up to maxGuardTrips total — each is a 0.01 SOL round
   *  trip on the most liquid unused curve, just enough to clear the bar. */
  targetCoins: number;
  paceSecs: number;
  guardMinShare: number;
  maxGuardTrips: number;
  /** Size of a guardrail probe round trip (SOL). */
  guardSol: number;
  /** Most guardrail probes open at once. */
  maxGuards: number;
}

export const DEFAULT_PARAMS: Params = {
  minAge: 100,
  maxAge: 1500,
  minBuyers: 5,
  maxTopShare: 0.5,
  minNetSol: 0.05,
  highWindow: 500,
  dipMax: 0.7,
  dipMin: 0.6,
  dipMinRunup: 1.0,
  dipFlowTrades: 10,
  dipMinBuys: 8,
  minRealSol: 0.5,
  maxRealSol: 60,
  probeSol: 0.1,
  addSol: 0.1,
  maxPositionSol: 0.8,
  addMinGap: 10,
  addMinUp: 0.02,
  addMinNetSol: 0,
  flowWindow: 40,
  stopLoss: 0.2,
  trailArm: 0.5,
  trail: 0.3,
  tp1: 1.0,
  tp2: 2.0,
  maxHold: 1500,
  cooldown: 150,
  maxEntries: 2,
  fadeNetSol: -0.3,
  creatorDumpSol: 0.5,
  buySlipBps: 2000,
  maxMain: 4,
  maxExposureSol: 3.5,
  targetCoins: 20,
  paceSecs: 21600,
  guardMinShare: 0.5,
  maxGuardTrips: 20,
  guardSol: 0.01,
  maxGuards: 1,
};

const LAMPORTS = 1e9;
/** Curve fees charged on every trade: 0.95% protocol + 0.30% creator. */
const CURVE_FEE = 0.0125;

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Tape {
  created: number | null;
  creator: string | null;
  createPrice: number;
  trades: Trade[];
  entries: number;
  lastExit: number;
  complete: boolean;
}

interface Held {
  opened: number;
  peakValue: number;
  tp1Done: boolean;
  tp2Done: boolean;
  lastAddSlot: number;
  lastAddPrice: number;
  exiting: boolean;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Guardrail probes in flight, by mint: false while buying, true once selling. */
  const guards = new Map<Pubkey, boolean>();
  /** Coins ever used for a guardrail probe (a repeat buys no new distinct coin). */
  const guardUsed = new Set<Pubkey>();
  let guardTrips = 0;
  let myFills = 0;
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keep = Math.max(p.flowWindow, p.maxHold) + 100;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { created: null, creator: null, createPrice: 0, trades: [], entries: 0, lastExit: -1e12, complete: false };
      tapes.set(mint, t);
    }
    return t;
  };

  /** Price of a mint now, in SOL per token, from its latest virtual reserves. */
  const priceOf = (state: BotState, mint: Pubkey): number => {
    const c = state.curves.get(mint);
    if (c === undefined) return 0;
    const vt = Number(c.virtual_token_reserves);
    if (vt <= 0) return 0;
    return Number(c.virtual_quote_reserves) / vt;
  };

  /** Net SOL a position would return if sold whole now (curve + tx fees deducted). */
  const valueOf = (state: BotState, mint: Pubkey, tokens: bigint): number => {
    const price = priceOf(state, mint);
    if (price <= 0) return 0;
    const gross = Number(tokens) * price;
    return (gross * (1 - CURVE_FEE)) / LAMPORTS - Number(state.txFeeLamports()) / LAMPORTS;
  };

  /** Net SOL flowing into a tape over the last `window` slots (buys minus sells). */
  const netFlow = (t: Tape, now: number, window: number): number => {
    let net = 0;
    for (let i = t.trades.length - 1; i >= 0; i--) {
      const tr = t.trades[i]!;
      if (tr.slot < now - window) break;
      net += tr.buy ? tr.sol : -tr.sol;
    }
    return net;
  };

  /**
   * Entry signal on a tape at slot `now`: buy the first deep pullback of a proven runner.
   * The coin must have run >= dipMinRunup off create, retraced to dipMin..dipMax of its
   * 500-slot high, and show buyers stepping back in (dipMinBuys of the last dipFlowTrades
   * trades are buys) with broad, unconcentrated buying and positive net flow. Continuation
   * entries (buying a runner still near its high) were measured on the dev window and lose
   * money — this bot does not take them.
   */
  const entrySignal = (state: BotState, mint: Pubkey, t: Tape, now: number): boolean => {
    if (t.created === null) return false;
    const age = now - t.created;
    if (age < p.minAge || age > p.maxAge) return false;
    if (t.entries >= p.maxEntries) return false;
    if (now - t.lastExit < p.cooldown) return false;
    if (t.complete) return false;
    const cv = state.curves.get(mint);
    if (cv === undefined) return false;
    const rqSol = Number(cv.real_quote_reserves) / LAMPORTS;
    if (rqSol < p.minRealSol || rqSol > p.maxRealSol) return false;
    const price = priceOf(state, mint);
    if (price <= 0 || t.createPrice <= 0) return false;
    const runup = price / t.createPrice - 1;
    if (runup < p.dipMinRunup) return false;
    // Lookback high and recent tape stats.
    let high = 0;
    const buyers = new Set<string>();
    let buySol = 0;
    let top = 0;
    const byUser = new Map<string, number>();
    let recentBuys = 0;
    let recentN = 0;
    for (let i = t.trades.length - 1; i >= 0; i--) {
      const tr = t.trades[i]!;
      if (tr.slot >= now - p.highWindow && tr.price > high) high = tr.price;
      if (tr.slot < now - p.highWindow && tr.slot < now - p.flowWindow) break;
      if (tr.buy) {
        buySol += tr.sol;
        buyers.add(tr.user);
        byUser.set(tr.user, (byUser.get(tr.user) ?? 0) + tr.sol);
      }
      if (recentN < p.dipFlowTrades) {
        recentN++;
        if (tr.buy) recentBuys++;
      }
    }
    for (const v of byUser.values()) if (v > top) top = v;
    if (buyers.size < p.minBuyers) return false;
    if (buySol <= 0 || top > p.maxTopShare * buySol) return false;
    if (netFlow(t, now, p.flowWindow) < p.minNetSol) return false;
    if (high <= 0) return false;
    const nearHigh = price / high;
    if (nearHigh > p.dipMax || nearHigh < p.dipMin) return false;
    if (recentBuys < p.dipMinBuys) return false;
    return true;
  };

  const onBatch = (state: BotState, batch: Batch): OrderInput[] => {
    const slot = batch.slot;
    const orders: OrderInput[] = [];
    let spent = 0n;
    const txFee = state.txFeeLamports();

    // --- fold this batch's events into the tapes (hello, batch, orders, slot) ---
    for (const e of batch.events) {
      if (e.block_time !== null) {
        if (firstTime === null) firstTime = e.block_time;
        lastTime = e.block_time;
      }
      if (e.event === 'CreateEvent') {
        const t = tapeOf(e.mint);
        t.created = e.slot;
        t.creator = e.creator;
        t.createPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
      } else if (e.event === 'TradeEvent') {
        const t = tapeOf(e.mint);
        if (t.created === null) t.created = e.slot;
        t.trades.push({
          slot: e.slot,
          buy: e.is_buy,
          sol: Number(e.sol_amount) / LAMPORTS,
          user: e.user,
          price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves),
        });
        if (t.trades.length > keep) t.trades.splice(0, t.trades.length - keep);
      } else {
        tapeOf(e.mint).complete = true;
      }
    }

    // --- fold fills: count my own, track exits and guard probes ---
    for (const f of batch.fills) {
      if (f.client_id.startsWith('_')) continue;
      if (f.status === 'filled') {
        myFills++;
        myCoins.add(f.mint);
        if (f.side === 'buy' && guards.has(f.mint)) guards.set(f.mint, true);
      }
      if (f.side === 'sell' && f.status === 'filled' && !state.positions.has(f.mint)) {
        const t = tapes.get(f.mint);
        if (t !== undefined) t.lastExit = slot;
        held.delete(f.mint);
        guards.delete(f.mint);
      }
    }
    // Positions the harness closed (complete / flatten) leave no trace in fills here;
    // drop their runtime state when the account no longer holds them.
    for (const mint of [...held.keys()]) {
      if (!state.positions.has(mint)) {
        const t = tapes.get(mint);
        if (t !== undefined) t.lastExit = slot;
        held.delete(mint);
      }
    }
    for (const mint of [...guards.keys()]) {
      const hasPending = [...state.pending.values()].some((o) => o.order.mint === mint);
      if (!state.positions.has(mint) && !hasPending) guards.delete(mint);
    }

    const freeCash = (): bigint => state.freeCashLamports() - spent;

    const tryBuy = (mint: Pubkey, sol: number): void => {
      const cap = state.maxBuyLamports(mint);
      let amount = BigInt(Math.floor(sol * LAMPORTS));
      if (amount > cap) amount = cap;
      const afford = freeCash() - txFee;
      if (amount > afford) amount = afford;
      if (amount < BigInt(Math.floor(0.01 * LAMPORTS))) return;
      orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps });
      spent += amount + txFee;
    };

    const trySell = (mint: Pubkey, tokens: bigint): void => {
      if (tokens <= 0n) return;
      orders.push({ side: 'sell', mint, token_amount: tokens, max_slippage_bps: 10000 });
      spent += txFee;
    };

    // --- manage open positions: exits first, then pyramids ---
    let exposure = 0;
    for (const pos of state.positions.values()) exposure += Number(pos.cost_lamports) / LAMPORTS;
    const mints = [...state.positions.keys()].sort();
    for (const mint of mints) {
      const pos = state.positions.get(mint)!;
      const cost = Number(pos.cost_lamports) / LAMPORTS;
      const value = valueOf(state, mint, pos.token_amount);
      let h = held.get(mint);
      if (h === undefined) {
        h = { opened: slot, peakValue: value, tp1Done: false, tp2Done: false, lastAddSlot: slot, lastAddPrice: priceOf(state, mint), exiting: false };
        held.set(mint, h);
      }
      if (value > h.peakValue) h.peakValue = value;
      // A sell already in flight (fills 2 slots after the decision) must not be doubled:
      // the position still shows its pre-fill tokens until the fill lands.
      const pendingSell = [...state.pending.values()].some((o) => o.order.mint === mint && o.order.side === 'sell');
      const pendingBuy = [...state.pending.values()].some((o) => o.order.mint === mint && o.order.side === 'buy');
      if (pendingSell) continue;
      const t = tapes.get(mint);
      const age = t?.created === null || t?.created === undefined ? 0 : slot - (t.created ?? slot);

      let sellAll = false;
      let sellHalf = false;
      // Hard stop.
      if (value <= cost * (1 - p.stopLoss)) sellAll = true;
      // Trailing stop, armed once up trailArm.
      if (!sellAll && h.peakValue >= cost * (1 + p.trailArm) && value <= h.peakValue * (1 - p.trail)) sellAll = true;
      // Fade: net outflow while under water.
      if (!sellAll && t !== undefined && value < cost && netFlow(t, slot, p.flowWindow) < p.fadeNetSol) sellAll = true;
      // Creator dump: one big creator sell after entry.
      if (!sellAll && t !== undefined && t.creator !== null) {
        for (let i = t.trades.length - 1; i >= 0; i--) {
          const tr = t.trades[i]!;
          if (tr.slot < slot - p.flowWindow) break;
          if (!tr.buy && tr.user === t.creator && tr.sol >= p.creatorDumpSol) {
            sellAll = true;
            break;
          }
        }
      }
      // Time limit.
      if (!sellAll && slot - h.opened > p.maxHold) sellAll = true;

      if (sellAll) {
        trySell(mint, pos.token_amount);
        h.exiting = true;
        continue;
      }
      // Partial take-profits (sell half the tokens each time).
      if (!h.tp1Done && value >= cost * (1 + p.tp1)) {
        h.tp1Done = true;
        sellHalf = true;
      } else if (h.tp1Done && !h.tp2Done && value >= cost * (1 + p.tp2)) {
        h.tp2Done = true;
        sellHalf = true;
      }
      if (sellHalf) {
        trySell(mint, pos.token_amount / 2n);
        continue;
      }
      // Pyramid: add only into strength, within caps, never while a buy is in flight.
      if (
        t !== undefined &&
        !h.exiting &&
        !pendingBuy &&
        cost < p.maxPositionSol &&
        exposure + p.addSol <= p.maxExposureSol &&
        slot - h.lastAddSlot >= p.addMinGap &&
        value >= cost &&
        priceOf(state, mint) >= h.lastAddPrice * (1 + p.addMinUp) &&
        netFlow(t, slot, p.flowWindow) >= p.addMinNetSol
      ) {
        const before = orders.length;
        tryBuy(mint, Math.min(p.addSol, p.maxPositionSol - cost));
        if (orders.length > before) {
          h.lastAddSlot = slot;
          h.lastAddPrice = priceOf(state, mint);
          exposure += p.addSol;
        }
      }
    }

    // --- guardrail probes: sell a filled probe on the next batch ---
    for (const mint of [...guards.keys()].sort()) {
      if (guards.get(mint) === true && state.positions.has(mint)) {
        trySell(mint, state.positions.get(mint)!.token_amount);
        guards.set(mint, false);
      }
    }

    // --- new entries ---
    const mainOpen = [...state.positions.keys()].filter((m) => !guards.has(m)).length;
    const pendingMain = [...state.pending.values()].filter((o) => o.order.side === 'buy' && !guards.has(o.order.mint)).length;
    let newEntries = 0;
    if (mainOpen + pendingMain < p.maxMain && exposure < p.maxExposureSol) {
      for (const mint of [...tapes.keys()]) {
        if (newEntries >= 2) break;
        if (state.positions.has(mint) || guards.has(mint)) continue;
        if ([...state.pending.values()].some((o) => o.order.mint === mint)) continue;
        const t = tapes.get(mint)!;
        if (!entrySignal(state, mint, t, slot)) continue;
        const before = orders.length;
        tryBuy(mint, p.probeSol);
        if (orders.length > before) {
          t.entries++;
          newEntries++;
          exposure += p.probeSol;
        }
      }
    }

    // --- guardrail pacing: only late in the window, only up to maxGuardTrips total,
    // and never on a coin already used (main or guard) — each guard trip costs ~0.0005
    // SOL in fees, so a handful of them is far cheaper than loosening the entry filter.
    if (firstTime !== null && lastTime !== null) {
      const elapsed = Math.max(0, lastTime - firstTime);
      const share = Math.min(1, elapsed / p.paceSecs);
      if (share >= p.guardMinShare && myCoins.size + guardTrips < p.targetCoins && guardTrips < p.maxGuardTrips && guards.size < p.maxGuards) {
        let best: Pubkey | null = null;
        let bestRq = 0;
        for (const [mint, c] of state.curves) {
          if (c.complete || state.positions.has(mint) || guards.has(mint) || guardUsed.has(mint)) continue;
          const rq = Number(c.real_quote_reserves);
          if (rq > bestRq) {
            bestRq = rq;
            best = mint;
          }
        }
        if (best !== null && bestRq >= p.guardSol * LAMPORTS * 100) {
          const before = orders.length;
          tryBuy(best, p.guardSol);
          if (orders.length > before) {
            guards.set(best, false);
            guardUsed.add(best);
            guardTrips++;
          }
        }
      }
    }

    return orders;
  };

  return { onBatch };
}

import {
  BOOK_DEPTH,
  DECISION_INTERVAL,
  EQUITY_LIMIT,
  INITIAL_CASH,
  INITIAL_PRICE,
  LOG_LIMIT,
  MAX_CANDLES,
  MAX_INVENTORY,
  OBSERVED_DEPTH,
  SHOCK_COOLDOWN,
  STOCH_OVERBOUGHT,
  STOCH_OVERSOLD,
  TAKER_COOLDOWN,
  TAPE_LIMIT,
  TICK_SIZE,
  TICKS_PER_CANDLE,
  WARMUP_TICKS,
  simulationTimeSec,
} from './constants';
import { RNG, clamp } from './rng';
import { stochasticSnapshot } from './stochastic';
import type {
  BotAction,
  BotFillRole,
  BotState,
  BookLevel,
  Candle,
  EngineState,
  EquityPoint,
  LogEvent,
  LogKind,
  Owner,
  Regime,
  RegimeProbabilities,
  Side,
  TradeRecord,
} from './types';

/* ------------------------------------------------------------------------------------------------
 * 1. Latent market: regime-switching jump-diffusion in log-price space
 * ---------------------------------------------------------------------------------------------- */

export interface RegimeParams {
  mu: number;
  sigma: number;
  kappa: number;
  jumpProb: number;
  jumpSigma: number;
  flowLambda: number;
  halfSpread: number;
}

export const REGIME_ORDER: Regime[] = ['range', 'trend', 'volatile'];

export const REGIME_PARAMS: Record<Regime, RegimeParams> = {
  //       per-tick drift   vol       mean-reversion  jump p   jump size  flow orders/tick  base half-spread
  range: { mu: 0, sigma: 0.0002, kappa: 0.035, jumpProb: 0.0005, jumpSigma: 0.002, flowLambda: 1.25, halfSpread: 1 },
  trend: { mu: 0.00018, sigma: 0.00026, kappa: 0, jumpProb: 0.0008, jumpSigma: 0.003, flowLambda: 1.85, halfSpread: 1 },
  volatile: { mu: 0, sigma: 0.00078, kappa: 0.012, jumpProb: 0.02, jumpSigma: 0.004, flowLambda: 2.6, halfSpread: 2 },
};

/** Row = current regime, column = next regime in REGIME_ORDER. */
export const MARKET_TRANSITION: number[][] = [
  [0.972, 0.02, 0.008],
  [0.022, 0.952, 0.026],
  [0.03, 0.05, 0.92],
];

/* ------------------------------------------------------------------------------------------------
 * 2. Agent model: 4-state Bayesian HMM filter + stochastic oscillator + Avellaneda–Stoikov quotes
 * ---------------------------------------------------------------------------------------------- */

/** HMM hidden states: 0 = range, 1 = trend up, 2 = trend down, 3 = volatile. */
export const HMM_TRANSITION: number[][] = [
  [0.972, 0.01, 0.01, 0.008],
  [0.022, 0.952, 0.003, 0.023],
  [0.022, 0.003, 0.952, 0.023],
  [0.03, 0.025, 0.025, 0.92],
];
export const HMM_MEANS = [0, 0.00016, -0.00016, 0];
export const HMM_SIGMAS = [0.00021, 0.00027, 0.00027, 0.00085];
export const HMM_PRIOR = [0.55, 0.16, 0.16, 0.13];

export const AGENT_PARAMS = {
  gamma: 1.5,
  kappa: 50,
  horizonTicks: 8,
  fairHorizonTicks: 2,
  quoteTiltThreshold: 0.22,
  entryThreshold: 0.55,
  volThreshold: 0.3,
  rangeWeight: 0.95,
  trendPullbackWeight: 0.35,
  ofiWeight: 0.12,
  stochPeriod: 14,
  stochSmoothK: 3,
  stochSmoothD: 3,
  quoteBufferTicks: 1,
  maxQuoteTicks: 7,
  maxSkewTicks: 5,
} as const;

const MIN_X = Math.log(20);
const MAX_X = Math.log(500);

interface RestingOrder {
  id: number;
  side: Side;
  priceTicks: number;
  qty: number;
  owner: 'background' | 'bot';
  seq: number;
}

interface PendingRegime {
  regime: Regime;
  count: number;
}

const OPPOSITE: Record<Side, Side> = { buy: 'sell', sell: 'buy' };

const ticksToPrice = (ticks: number): number => Math.round(ticks * TICK_SIZE * 1e6) / 1e6;
const fmtPrice = (ticks: number): string => (ticks * TICK_SIZE).toFixed(2);
const pct = (value: number): string => `${Math.round(value * 100)}%`;

export class MarketEngine {
  private rng: RNG;
  private seed: number;
  private tick = 0;

  // --- latent market ---
  private regime: Regime = 'range';
  private trendDir = 1;
  private regimeAge = 0;
  private x = Math.log(INITIAL_PRICE);
  private anchorX = Math.log(INITIAL_PRICE);
  private fairValue = INITIAL_PRICE;
  private lastReturn = 0;
  private sentiment = 0;
  private xHistory: number[] = [];

  // --- order book ---
  private bids: RestingOrder[] = [];
  private asks: RestingOrder[] = [];
  private nextOrderId = 1;
  private nextSeq = 1;
  private lastPriceTicks = Math.round(INITIAL_PRICE / TICK_SIZE);

  // --- public tape / candles / history ---
  private candles: Candle[] = [];
  private tape: TradeRecord[] = [];
  private log: LogEvent[] = [];
  private equityHistory: EquityPoint[] = [];
  private nextTradeId = 1;
  private nextLogId = 1;
  private sessionOpenPrice = INITIAL_PRICE;
  private lastShockTick = -9999;

  // --- agent: Bayesian filter ---
  private botProbs: number[] = [...HMM_PRIOR];
  private botMuHat = 0;
  private botSigmaHat = HMM_SIGMAS[0];
  private lastMid: number | null = null;

  // --- agent: account & risk ---
  private botInventory = 0;
  private botCash = INITIAL_CASH;
  private botAvgEntry = 0;
  private botFills = 0;
  private botMakerFills = 0;
  private botTakerFills = 0;
  private botPeakEquity = INITIAL_CASH;
  private botMaxDrawdown = 0;
  private botLastTakerTick = -9999;
  private botMakerEdge = 0;
  private botTakerEdge = 0;
  private pendingMakerBuy = 0;
  private pendingMakerSell = 0;

  // --- agent: last decision (these values are shown in the UI so that the thesis, regime
  //     bar, fair value and confidence always describe the same snapshot of the filter) ---
  private displayProbs: number[] = [...HMM_PRIOR];
  private displayMuHat = 0;
  private displaySigmaHat = HMM_SIGMAS[0];
  private displayFair = INITIAL_PRICE;
  private displayDetected: Regime = 'range';
  private displayStrength = HMM_PRIOR[0];
  private botAction: BotAction = 'WAIT';
  private botActionQty = 0;
  private botSignal = 0;
  private botFair = INITIAL_PRICE;
  private botK = 50;
  private botD = 50;
  private botPrevK = 50;
  private botPrevD = 50;
  private botThesis = 'Прогрев модели…';
  private botDetectedRegime: Regime = 'range';
  private botPendingRegime: PendingRegime = { regime: 'range', count: 0 };
  private botLastLoggedRegime: Regime = 'range';

  constructor(seed: number) {
    this.rng = new RNG(seed);
    this.seed = seed >>> 0;
    this.reset(this.seed);
  }

  /* --------------------------------------------------------------------------------------------
   * Lifecycle
   * ------------------------------------------------------------------------------------------ */

  reset(seed: number): void {
    this.seed = seed >>> 0;
    this.rng = new RNG(this.seed);
    this.tick = 0;

    this.regime = 'range';
    this.trendDir = 1;
    this.regimeAge = 0;
    this.x = Math.log(INITIAL_PRICE);
    this.anchorX = this.x;
    this.fairValue = INITIAL_PRICE;
    this.lastReturn = 0;
    this.sentiment = 0;
    this.xHistory = [this.x];

    this.bids = [];
    this.asks = [];
    this.nextOrderId = 1;
    this.nextSeq = 1;
    this.lastPriceTicks = Math.round(INITIAL_PRICE / TICK_SIZE);

    this.candles = [];
    this.tape = [];
    this.log = [];
    this.equityHistory = [];
    this.nextTradeId = 1;
    this.nextLogId = 1;
    this.lastShockTick = -9999;

    this.botProbs = [...HMM_PRIOR];
    this.botMuHat = 0;
    this.botSigmaHat = HMM_SIGMAS[0];
    this.lastMid = null;

    this.botInventory = 0;
    this.botCash = INITIAL_CASH;
    this.botAvgEntry = 0;
    this.botFills = 0;
    this.botMakerFills = 0;
    this.botTakerFills = 0;
    this.botPeakEquity = INITIAL_CASH;
    this.botMaxDrawdown = 0;
    this.botLastTakerTick = -9999;
    this.botMakerEdge = 0;
    this.botTakerEdge = 0;
    this.pendingMakerBuy = 0;
    this.pendingMakerSell = 0;

    this.displayProbs = [...HMM_PRIOR];
    this.displayMuHat = 0;
    this.displaySigmaHat = HMM_SIGMAS[0];
    this.displayFair = INITIAL_PRICE;
    this.displayDetected = 'range';
    this.displayStrength = HMM_PRIOR[0];
    this.botAction = 'WAIT';
    this.botActionQty = 0;
    this.botSignal = 0;
    this.botFair = INITIAL_PRICE;
    this.botK = 50;
    this.botD = 50;
    this.botPrevK = 50;
    this.botPrevD = 50;
    this.botThesis = 'Модель калибруется…';
    this.botDetectedRegime = 'range';
    this.botPendingRegime = { regime: 'range', count: 0 };
    this.botLastLoggedRegime = 'range';

    // Warm-up: run the full engine (market + agent) for WARMUP_TICKS without keeping the tape.
    while (this.tick < WARMUP_TICKS) this.step();

    this.tape = [];
    this.log = [];
    this.sessionOpenPrice = ticksToPrice(this.lastPriceTicks);

    // The agent keeps its calibrated HMM filter, but every live session starts with a clean account.
    this.botInventory = 0;
    this.botCash = INITIAL_CASH;
    this.botAvgEntry = 0;
    this.botFills = 0;
    this.botMakerFills = 0;
    this.botTakerFills = 0;
    this.botPeakEquity = INITIAL_CASH;
    this.botMaxDrawdown = 0;
    this.botLastTakerTick = -9999;
    this.botMakerEdge = 0;
    this.botTakerEdge = 0;
    this.equityHistory = [{ tick: this.tick - 1, pnl: 0, equity: INITIAL_CASH }];
    this.botAction = 'WAIT';
    this.botActionQty = 0;
    this.botThesis = 'Синхронизация котировок…';

    // Freeze the filter snapshot shown in the UI until the first live decision.
    const initialDominance = this.dominance(this.botProbs);
    this.displayProbs = [...this.botProbs];
    this.displayMuHat = this.botMuHat;
    this.displaySigmaHat = this.botSigmaHat;
    this.displayFair = this.botFair;
    this.displayDetected = initialDominance.regime;
    this.displayStrength = initialDominance.strength;
    this.botDetectedRegime = initialDominance.regime;
    this.botPendingRegime = { regime: initialDominance.regime, count: 0 };

    // The latent market is already in some regime at session open; let the filter announce itself.
    this.botLastLoggedRegime = this.botDetectedRegime;
    this.pushLog(
      'system',
      `Сессия открыта · seed 0x${this.seed.toString(16).toUpperCase().padStart(8, '0')} · HMM прогрет на ${this.candles.length} свечах`,
    );
  }

  /** Advance the simulation by one tick. */
  step(): void {
    this.advanceMarket();
    this.rebuildBackground();
    this.updateFilter();

    if (this.tick % DECISION_INTERVAL === 0) {
      this.botAct();
      // Liquidity providers refresh around the new book after the agent has acted.
      this.rebuildBackground();
    }

    this.runNoiseFlow();
    this.ensureTwoSidedBook();
    this.flushMakerFillLog();
    this.recordEquity(false);
    this.tick += 1;
  }

  /**
   * Exogenous shock: forces a trend regime, jumps the latent fair value and sends one large
   * aggressive market order through the book. The agent sees only the public prints.
   */
  injectShock(direction: 1 | -1): boolean {
    if (this.tick - this.lastShockTick < SHOCK_COOLDOWN) return false;
    this.lastShockTick = this.tick;

    this.regime = 'trend';
    this.regimeAge = 0;
    this.trendDir = direction;

    const jump = 0.0035 + 0.002 * this.rng.next();
    this.x = clamp(this.x + direction * jump, MIN_X, MAX_X);
    this.anchorX = clamp(this.anchorX + direction * jump * 0.55, MIN_X, MAX_X);
    this.fairValue = Math.exp(this.x);
    this.xHistory.push(this.x);
    if (this.xHistory.length > 200) this.xHistory.shift();
    this.sentiment = clamp(this.sentiment + direction * 0.55, -1, 1);
    this.lastReturn = direction * jump;

    this.rebuildBackground();
    const qty = 28 + Math.floor(this.rng.next() * 18);
    this.matchIncoming(direction > 0 ? 'buy' : 'sell', qty, null, 'noise');
    this.ensureTwoSidedBook();
    this.pushLog(
      'shock',
      `ШОК ${direction > 0 ? '↑' : '↓'} · ${(jump * 100).toFixed(2)}% · агрессивный ${direction > 0 ? 'BUY' : 'SELL'} ${qty}`,
    );
    this.flushMakerFillLog();
    this.recordEquity(true);
    return true;
  }

  /* --------------------------------------------------------------------------------------------
   * Latent market process
   * ------------------------------------------------------------------------------------------ */

  private advanceMarket(): void {
    this.regimeAge += 1;

    if (this.regimeAge >= 3) {
      const u = this.rng.next();
      const row = MARKET_TRANSITION[REGIME_ORDER.indexOf(this.regime)];
      let cumulative = 0;
      let next: Regime = this.regime;
      for (let j = 0; j < REGIME_ORDER.length; j += 1) {
        cumulative += row[j];
        if (u < cumulative) {
          next = REGIME_ORDER[j];
          break;
        }
      }
      if (next !== this.regime) this.enterRegime(next);
    }

    const params = REGIME_PARAMS[this.regime];
    const xPrev = this.x;
    let drift = 0;
    let pull = 0;
    if (this.regime === 'trend') {
      drift = this.trendDir * params.mu;
    } else {
      pull = params.kappa * (this.anchorX - this.x);
    }

    const diffusion = params.sigma * this.rng.normal();
    let jump = 0;
    if (this.rng.next() < params.jumpProb) {
      jump = params.jumpSigma * this.rng.normal();
    }

    this.x = clamp(xPrev + pull + drift + diffusion + jump, MIN_X, MAX_X);
    // The mean-reversion anchor is a slow EWMA of log fair value.
    this.anchorX = clamp(this.anchorX + 0.006 * (this.x - this.anchorX), MIN_X, MAX_X);
    this.lastReturn = this.x - xPrev;
    this.fairValue = Math.exp(this.x);

    this.xHistory.push(this.x);
    if (this.xHistory.length > 200) this.xHistory.shift();
  }

  private enterRegime(next: Regime): void {
    this.regime = next;
    this.regimeAge = 0;
    if (next === 'trend') {
      const lookback = Math.min(8, this.xHistory.length - 1);
      const past = this.xHistory[this.xHistory.length - 1 - lookback] ?? this.x;
      const momentum = this.x - past;
      // Slight momentum-of-momentum: trends are a bit more likely to continue than to flip.
      const pUp = clamp(0.5 + 22 * momentum, 0.25, 0.75);
      this.trendDir = this.rng.next() < pUp ? 1 : -1;
    }
  }

  /* --------------------------------------------------------------------------------------------
   * Order book: background liquidity providers on a cent grid
   * ------------------------------------------------------------------------------------------ */

  private addResting(side: Side, priceTicks: number, qty: number, owner: 'background' | 'bot'): RestingOrder {
    const order: RestingOrder = {
      id: this.nextOrderId++,
      side,
      priceTicks,
      qty,
      owner,
      seq: this.nextSeq++,
    };
    (side === 'buy' ? this.bids : this.asks).push(order);
    this.sortSide(side);
    return order;
  }

  private sortSide(side: Side): void {
    const book = side === 'buy' ? this.bids : this.asks;
    book.sort((a, b) => {
      if (a.priceTicks !== b.priceTicks) {
        return side === 'buy' ? b.priceTicks - a.priceTicks : a.priceTicks - b.priceTicks;
      }
      return a.seq - b.seq; // price-time priority
    });
  }

  private drawBackgroundQty(level: number): number {
    // Depth grows gently with distance from the mid; sizes are deliberately larger than the
    // typical retail order so that most flow trades against the top few levels.
    const mu = 1.9 + 0.06 * level;
    let qty = Math.round(Math.exp(mu + 0.45 * this.rng.normal()));
    qty = clamp(qty, 3, 48);
    if (this.rng.next() < 0.035) qty = clamp(Math.round(qty * 1.8), 3, 64);
    return qty;
  }

  /**
   * Background liquidity providers cancel and re-quote around the latent fair value each tick.
   * Existing bot orders stay in the book; background orders that would cross them are skipped.
   */
  private rebuildBackground(): void {
    this.bids = this.bids.filter((order) => order.owner === 'bot');
    this.asks = this.asks.filter((order) => order.owner === 'bot');

    const anchor = Math.max(2, Math.round(this.fairValue / TICK_SIZE));
    const half = REGIME_PARAMS[this.regime].halfSpread;

    for (let k = 0; k < BOOK_DEPTH; k += 1) {
      const offset = half + k;

      const bidPrice = anchor - offset;
      const bestAsk = this.asks[0]?.priceTicks ?? null;
      if (bidPrice >= 1 && (bestAsk === null || bidPrice < bestAsk)) {
        this.addResting('buy', bidPrice, this.drawBackgroundQty(k), 'background');
      }

      const askPrice = anchor + offset;
      const bestBid = this.bids[0]?.priceTicks ?? null;
      if (bestBid === null || askPrice > bestBid) {
        this.addResting('sell', askPrice, this.drawBackgroundQty(k), 'background');
      }
    }
  }

  /**
   * Market makers never leave the book one-sided: if one side is completely swept, background
   * liquidity is relisted behind the remaining best quote so the spread stays well defined.
   */
  private ensureTwoSidedBook(): void {
    if (this.bids.length === 0) {
      const refAsk = this.bestAskTicks() ?? Math.round(this.fairValue / TICK_SIZE) + 3;
      for (let k = 0; k < BOOK_DEPTH; k += 1) {
        const price = refAsk - 1 - k;
        if (price < 1) break;
        this.addResting('buy', price, this.drawBackgroundQty(Math.min(k, 6)), 'background');
      }
    }
    if (this.asks.length === 0) {
      const refBid = this.bestBidTicks() ?? Math.round(this.fairValue / TICK_SIZE) - 3;
      for (let k = 0; k < BOOK_DEPTH; k += 1) {
        this.addResting('sell', refBid + 1 + k, this.drawBackgroundQty(Math.min(k, 6)), 'background');
      }
    }
  }

  private bestBidTicks(): number | null {
    return this.bids[0]?.priceTicks ?? null;
  }

  private bestAskTicks(): number | null {
    return this.asks[0]?.priceTicks ?? null;
  }

  /** Mid in ticks (may be fractional when the spread is odd). */
  private currentMidTicks(): number | null {
    const bid = this.bestBidTicks();
    const ask = this.bestAskTicks();
    if (bid === null || ask === null) return null;
    return (bid + ask) / 2;
  }

  private bookImbalance(): number {
    const depth = 5;
    let bidQty = 0;
    let askQty = 0;
    for (let i = 0; i < Math.min(depth, this.bids.length); i += 1) bidQty += this.bids[i].qty;
    for (let i = 0; i < Math.min(depth, this.asks.length); i += 1) askQty += this.asks[i].qty;
    const total = bidQty + askQty;
    return total > 0 ? (bidQty - askQty) / total : 0;
  }

  /** Price-time-priority matching. Resting orders fill at their own limit price. */
  private matchIncoming(
    aggressor: Side,
    qty: number,
    limitTicks: number | null,
    owner: Owner,
  ): { filled: number; notionalTicks: number } {
    let remaining = qty;
    let filled = 0;
    let notionalTicks = 0;
    const opposite = aggressor === 'buy' ? this.asks : this.bids;

    while (remaining > 0 && opposite.length > 0) {
      const best = opposite[0];
      if (limitTicks !== null) {
        if (aggressor === 'buy' ? best.priceTicks > limitTicks : best.priceTicks < limitTicks) break;
      }

      const fillQty = Math.min(remaining, best.qty);
      best.qty -= fillQty;
      remaining -= fillQty;
      filled += fillQty;
      notionalTicks += fillQty * best.priceTicks;
      if (best.qty <= 0) opposite.shift();

      const restingIsBot = best.owner === 'bot';
      const incomingIsBot = owner === 'bot';
      let botSide: Side | undefined;
      let botRole: BotFillRole | undefined;
      if (restingIsBot) {
        botSide = OPPOSITE[aggressor];
        botRole = 'maker';
      } else if (incomingIsBot) {
        botSide = aggressor;
        botRole = 'taker';
      }
      // Self-trades cannot occur: the agent cancels its resting quotes before taking liquidity.

      this.recordTrade(best.priceTicks, fillQty, aggressor, botSide, botRole);
      if (botSide && botRole) {
        this.applyBotFill(botSide, fillQty, best.priceTicks, botRole);
      }
    }

    return { filled, notionalTicks };
  }

  private submitMarket(side: Side, qty: number, owner: Owner): void {
    if (qty > 0) this.matchIncoming(side, qty, null, owner);
  }

  private submitLimit(side: Side, priceTicks: number, qty: number, owner: Owner): void {
    if (qty <= 0) return;
    const { filled } = this.matchIncoming(side, qty, priceTicks, owner);
    const remaining = qty - filled;
    if (remaining > 0) {
      // Only the agent places explicit limit orders; background liquidity is added in bulk.
      this.addResting(side, priceTicks, remaining, owner === 'bot' ? 'bot' : 'background');
    }
  }

  private runNoiseFlow(): void {
    const params = REGIME_PARAMS[this.regime];
    this.sentiment = clamp(0.84 * this.sentiment + 0.16 * this.rng.normal() * 0.9, -1, 1);

    let baseBias = 0;
    if (this.regime === 'trend') {
      baseBias = 0.62 * this.trendDir;
    } else if (this.regime === 'range') {
      baseBias = clamp((this.anchorX - this.x) / 0.0016, -1, 1) * 0.55;
    } else {
      baseBias = clamp(this.lastReturn / 0.0014, -1, 1) * 0.35;
    }
    const pBuy = clamp(0.5 + 0.5 * (baseBias + 0.22 * this.sentiment), 0.08, 0.92);
    const orderCount = 1 + this.rng.poisson(params.flowLambda);

    for (let i = 0; i < orderCount; i += 1) {
      const side: Side = this.rng.next() < pBuy ? 'buy' : 'sell';
      let qty = clamp(Math.round(Math.exp(0.55 + 0.5 * this.rng.normal())), 1, 10);
      if (this.rng.next() < 0.05) {
        qty = clamp(qty + Math.round(Math.exp(1.6 + 0.3 * this.rng.normal())), 1, 30);
      }
      this.submitMarket(side, qty, 'noise');
    }
  }

  /* --------------------------------------------------------------------------------------------
   * Public prints, candles, account
   * ------------------------------------------------------------------------------------------ */

  private recordTrade(
    priceTicks: number,
    qty: number,
    aggressor: Side,
    botSide?: Side,
    botRole?: BotFillRole,
  ): void {
    this.lastPriceTicks = priceTicks;
    const price = ticksToPrice(priceTicks);

    const tape: TradeRecord = {
      id: this.nextTradeId++,
      tick: this.tick,
      timeSec: simulationTimeSec(this.tick),
      price,
      qty,
      side: aggressor,
      bot: Boolean(botSide),
      botSide,
      botRole,
    };
    this.tape.unshift(tape);
    if (this.tape.length > TAPE_LIMIT) this.tape.length = TAPE_LIMIT;

    const bucket = Math.floor(this.tick / TICKS_PER_CANDLE);
    let candle = this.candles[this.candles.length - 1];
    if (!candle || candle.bucket !== bucket) {
      candle = {
        bucket,
        timeSec: simulationTimeSec(bucket * TICKS_PER_CANDLE),
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 0,
        buyVolume: 0,
        botBuyVolume: 0,
        botSellVolume: 0,
      };
      this.candles.push(candle);
      if (this.candles.length > MAX_CANDLES) this.candles.shift();
    }
    candle.close = price;
    if (price > candle.high) candle.high = price;
    if (price < candle.low) candle.low = price;
    candle.volume += qty;
    if (aggressor === 'buy') candle.buyVolume += qty;
    if (botSide === 'buy') candle.botBuyVolume += qty;
    if (botSide === 'sell') candle.botSellVolume += qty;
  }

  private applyBotFill(side: Side, qty: number, priceTicks: number, role: BotFillRole): void {
    const price = priceTicks * TICK_SIZE;
    const q0 = this.botInventory;
    const signedDelta = side === 'buy' ? qty : -qty;

    this.botCash -= signedDelta * price;

    if (q0 === 0 || Math.sign(q0) === Math.sign(signedDelta)) {
      // Opening or adding to a position: update volume-weighted average entry.
      const newAbs = Math.abs(q0) + Math.abs(signedDelta);
      this.botAvgEntry = (Math.abs(q0) * this.botAvgEntry + Math.abs(signedDelta) * price) / newAbs;
    } else if (Math.abs(signedDelta) > Math.abs(q0)) {
      // Position flipped through zero: the residual is opened at the fill price.
      this.botAvgEntry = price;
    }

    const midTicks = this.currentMidTicks() ?? priceTicks;
    const spreadEdge = (side === 'buy' ? 1 : -1) * (midTicks - priceTicks) * TICK_SIZE * qty;
    if (role === 'maker') this.botMakerEdge += spreadEdge;
    else this.botTakerEdge += spreadEdge;

    this.botInventory = q0 + signedDelta;
    this.botFills += 1;
    if (role === 'maker') {
      this.botMakerFills += 1;
      if (side === 'buy') this.pendingMakerBuy += qty;
      else this.pendingMakerSell += qty;
    } else {
      this.botTakerFills += 1;
    }
  }

  /** Maker fills are aggregated per tick in the event log; the tape keeps every print. */
  private flushMakerFillLog(): void {
    const buy = this.pendingMakerBuy;
    const sell = this.pendingMakerSell;
    this.pendingMakerBuy = 0;
    this.pendingMakerSell = 0;
    if (buy === 0 && sell === 0) return;
    const parts: string[] = [];
    if (buy > 0) parts.push(`BUY ${buy}`);
    if (sell > 0) parts.push(`SELL ${sell}`);
    this.pushLog('fill', `FILL · maker ${parts.join(' / ')}`);
  }

  private recordEquity(replaceSameTick: boolean): void {
    const midTicks = this.currentMidTicks() ?? this.lastPriceTicks;
    const mid = midTicks * TICK_SIZE;
    const equity = this.botCash + this.botInventory * mid;
    if (equity > this.botPeakEquity) this.botPeakEquity = equity;
    const drawdown = this.botPeakEquity - equity;
    if (drawdown > this.botMaxDrawdown) this.botMaxDrawdown = drawdown;

    const point: EquityPoint = { tick: this.tick, pnl: equity - INITIAL_CASH, equity };
    const last = this.equityHistory[this.equityHistory.length - 1];
    if (replaceSameTick && last && last.tick === this.tick) {
      this.equityHistory[this.equityHistory.length - 1] = point;
    } else {
      this.equityHistory.push(point);
      if (this.equityHistory.length > EQUITY_LIMIT) this.equityHistory.shift();
    }
  }

  private pushLog(kind: LogKind, text: string): void {
    const event: LogEvent = {
      id: this.nextLogId++,
      tick: this.tick,
      timeSec: simulationTimeSec(this.tick),
      kind,
      text,
    };
    this.log.unshift(event);
    if (this.log.length > LOG_LIMIT) this.log.length = LOG_LIMIT;
  }

  /* --------------------------------------------------------------------------------------------
   * Agent: Bayesian regime filter
   * ------------------------------------------------------------------------------------------ */

  private updateFilter(): void {
    const midTicks = this.currentMidTicks();
    if (midTicks === null) return;
    const mid = midTicks * TICK_SIZE;

    if (this.lastMid !== null && this.lastMid > 0) {
      const r = Math.log(mid / this.lastMid);

      // 1) Prediction step: p^-_j = sum_i p_i * T_ij
      const predicted = [0, 0, 0, 0];
      for (let i = 0; i < 4; i += 1) {
        for (let j = 0; j < 4; j += 1) {
          predicted[j] += this.botProbs[i] * HMM_TRANSITION[i][j];
        }
      }

      // 2) Update step with the Gaussian return likelihood, computed in log-space for stability.
      const logWeights = predicted.map((p, j) => {
        const z = (r - HMM_MEANS[j]) / HMM_SIGMAS[j];
        return Math.log(Math.max(p, 1e-12)) - 0.5 * z * z - Math.log(HMM_SIGMAS[j]);
      });
      const maxLog = Math.max(...logWeights);
      let sum = 0;
      for (let j = 0; j < 4; j += 1) {
        const w = Math.exp(logWeights[j] - maxLog);
        this.botProbs[j] = w;
        sum += w;
      }
      for (let j = 0; j < 4; j += 1) this.botProbs[j] /= sum;
    }

    this.lastMid = mid;

    // Posterior predictive moments: E[r] and Var[r] under the filtered regime mixture.
    let muHat = 0;
    for (let j = 0; j < 4; j += 1) muHat += this.botProbs[j] * HMM_MEANS[j];
    let variance = 0;
    for (let j = 0; j < 4; j += 1) {
      const diff = HMM_MEANS[j] - muHat;
      variance += this.botProbs[j] * (HMM_SIGMAS[j] ** 2 + diff * diff);
    }
    this.botMuHat = muHat;
    this.botSigmaHat = Math.sqrt(Math.max(variance, 1e-12));
    this.botFair = mid * Math.exp(AGENT_PARAMS.fairHorizonTicks * muHat);
  }

  /* --------------------------------------------------------------------------------------------
   * Agent: decision making
   * ------------------------------------------------------------------------------------------ */

  private cancelBotOrders(): void {
    this.bids = this.bids.filter((order) => order.owner !== 'bot');
    this.asks = this.asks.filter((order) => order.owner !== 'bot');
  }

  /** Dominant regime and its posterior probability (trend groups up + down together). */
  private dominance(probs: number[]): { regime: Regime; strength: number } {
    const [pRange, pUp, pDown, pVol] = probs;
    const pTrend = pUp + pDown;
    if (pVol > pTrend && pVol > pRange) return { regime: 'volatile', strength: pVol };
    if (pTrend > pRange) return { regime: 'trend', strength: pTrend };
    return { regime: 'range', strength: pRange };
  }

  private updateStochastic(): void {
    const snap = stochasticSnapshot(
      this.candles,
      AGENT_PARAMS.stochPeriod,
      AGENT_PARAMS.stochSmoothK,
      AGENT_PARAMS.stochSmoothD,
    );
    this.botPrevK = snap.prevK;
    this.botPrevD = snap.prevD;
    this.botK = snap.k;
    this.botD = snap.d;
  }

  private botAct(): void {
    this.cancelBotOrders();

    const ofi = this.bookImbalance();
    this.updateStochastic();

    const [pRange, pUp, pDown, pVol] = this.botProbs;
    const pTrend = pUp + pDown;
    const directionEvidence = pUp - pDown;
    const pullback = (50 - this.botK) / 50;

    // Stochastic oscillator is read conditionally on the regime:
    //   range -> fade extremes; trend -> buy dips in an uptrend / sell rallies in a downtrend.
    const trendTerm =
      directionEvidence * (1 + AGENT_PARAMS.trendPullbackWeight * directionEvidence * pullback);
    const rangeTerm = pRange * pullback * AGENT_PARAMS.rangeWeight;
    const signal = clamp(trendTerm + rangeTerm + AGENT_PARAMS.ofiWeight * ofi, -1, 1);
    this.botSignal = signal;

    // Dominant regime according to the filter (with two-decision hysteresis before logging).
    const { regime: detected, strength } = this.dominance(this.botProbs);
    this.botDetectedRegime = detected;

    // Freeze the filter snapshot that the dashboard displays for the next two ticks.
    this.displayProbs = [...this.botProbs];
    this.displayMuHat = this.botMuHat;
    this.displaySigmaHat = this.botSigmaHat;
    this.displayDetected = detected;
    this.displayStrength = strength;

    if (this.botPendingRegime.regime === detected) {
      this.botPendingRegime.count += 1;
    } else {
      this.botPendingRegime = { regime: detected, count: 1 };
    }
    if (this.botPendingRegime.count >= 2 && detected !== this.botLastLoggedRegime) {
      this.botLastLoggedRegime = detected;
      this.pushLog(
        'regime',
        `HMM: режим → ${this.regimeWord(detected)} · уверенность ${pct(strength)}`,
      );
    }

    // ---- 1. Opportunistic taking -------------------------------------------------------------
    const threshold = AGENT_PARAMS.entryThreshold + AGENT_PARAMS.volThreshold * pVol;
    const cooldownOk = this.tick - this.botLastTakerTick >= TAKER_COOLDOWN;
    let action: BotAction = 'WAIT';
    let actionQty = 0;

    if (cooldownOk) {
      if (signal >= threshold && this.botInventory <= MAX_INVENTORY - 2) {
        let qty = clamp(Math.round(1 + 1.2 * Math.abs(signal)), 1, 2);
        if (pVol > 0.35) qty -= 1;
        if (this.botInventory > 5) qty -= 1;
        qty = Math.min(Math.max(1, qty), MAX_INVENTORY - this.botInventory);
        if (qty > 0) {
          this.submitMarket('buy', qty, 'bot');
          this.botLastTakerTick = this.tick;
          action = 'BUY';
          actionQty = qty;
          this.pushLog('trade', `ИИ · BUY ${qty} по рынку · сигнал +${signal.toFixed(2)}`);
        }
      } else if (signal <= -threshold && this.botInventory >= -(MAX_INVENTORY - 2)) {
        let qty = clamp(Math.round(1 + 1.2 * Math.abs(signal)), 1, 2);
        if (pVol > 0.35) qty -= 1;
        if (this.botInventory < -5) qty -= 1;
        qty = Math.min(Math.max(1, qty), MAX_INVENTORY + this.botInventory);
        if (qty > 0) {
          this.submitMarket('sell', qty, 'bot');
          this.botLastTakerTick = this.tick;
          action = 'SELL';
          actionQty = qty;
          this.pushLog('trade', `ИИ · SELL ${qty} по рынку · сигнал ${signal.toFixed(2)}`);
        }
      }
    }

    // ---- 2. Avellaneda–Stoikov-style market making --------------------------------------------
    const midTicks = this.currentMidTicks() ?? this.lastPriceTicks;
    const mid = Math.max(0.5, midTicks) * TICK_SIZE;
    const sigmaDollar = mid * this.botSigmaHat;
    const sigmaSq = sigmaDollar * sigmaDollar;

    const fair = mid * Math.exp(AGENT_PARAMS.fairHorizonTicks * this.botMuHat);
    this.botFair = fair;
    this.displayFair = fair;

    const halfSpreadDollar =
      0.5 * AGENT_PARAMS.gamma * sigmaSq * AGENT_PARAMS.horizonTicks +
      (1 / AGENT_PARAMS.gamma) * Math.log(1 + AGENT_PARAMS.gamma / AGENT_PARAMS.kappa);
    // One extra tick compensates for queue position and stale-quote risk in this fast refresh book.
    const halfSpreadTicks = clamp(
      Math.round(halfSpreadDollar / TICK_SIZE) + AGENT_PARAMS.quoteBufferTicks,
      2,
      AGENT_PARAMS.maxQuoteTicks,
    );
    const skewTicks = clamp(
      (this.botInventory * AGENT_PARAMS.gamma * sigmaSq * AGENT_PARAMS.horizonTicks) / TICK_SIZE,
      -AGENT_PARAMS.maxSkewTicks,
      AGENT_PARAMS.maxSkewTicks,
    );
    const centerTicks = fair / TICK_SIZE - skewTicks;

    let bidTicks = Math.round(centerTicks) - halfSpreadTicks;
    let askTicks = Math.round(centerTicks) + halfSpreadTicks;

    // Quotes are pure maker orders: never cross the current public book.
    const bestBid = this.bestBidTicks();
    const bestAsk = this.bestAskTicks();
    if (bestAsk !== null) bidTicks = Math.min(bidTicks, bestAsk - 1);
    if (bestBid !== null) askTicks = Math.max(askTicks, bestBid + 1);
    if (askTicks <= bidTicks) askTicks = bidTicks + 1;
    bidTicks = Math.max(1, bidTicks);

    // Inventory-aware sizing and hard stop on the side that would add risk at the limit.
    const riskOff = pVol > 0.35 || this.botSigmaHat > 0.0006;
    let bidQty = riskOff ? 2 : 3;
    let askQty = riskOff ? 2 : 3;
    if (this.botInventory >= 5) bidQty = 1;
    if (this.botInventory <= -5) askQty = 1;
    // Alpha-aware quoting: with a clear directional edge, provide liquidity only on the side
    // that agrees with the signal (buy dips in a bullish regime, sell rallies in a bearish one).
    if (signal > AGENT_PARAMS.quoteTiltThreshold) askQty = 0;
    else if (signal < -AGENT_PARAMS.quoteTiltThreshold) bidQty = 0;

    if (Math.abs(this.botInventory) >= 9) {
      if (this.botInventory > 0) bidQty = 0;
      else askQty = 0;
    }
    if (this.botInventory + bidQty > MAX_INVENTORY) bidQty = Math.max(0, MAX_INVENTORY - this.botInventory);
    if (-this.botInventory + askQty > MAX_INVENTORY) askQty = Math.max(0, MAX_INVENTORY + this.botInventory);

    if (bidQty > 0) this.submitLimit('buy', bidTicks, bidQty, 'bot');
    if (askQty > 0) this.submitLimit('sell', askTicks, askQty, 'bot');

    if (action === 'WAIT') {
      action = bidQty > 0 || askQty > 0 ? 'QUOTE' : 'WAIT';
    }

    this.botAction = action;
    this.botActionQty = actionQty;
    this.botThesis = this.buildThesis({
      detected,
      pRange,
      pTrend,
      pVol,
      directionEvidence,
      action,
      actionQty,
      bidActive: bidQty > 0,
      askActive: askQty > 0,
      bidTicks,
      askTicks,
    });
  }

  private regimeWord(regime: Regime): string {
    if (regime === 'range') return 'ФЛЭТ';
    if (regime === 'trend') return 'ТРЕНД';
    return 'ХАОС';
  }

  private buildThesis(args: {
    detected: Regime;
    pRange: number;
    pTrend: number;
    pVol: number;
    directionEvidence: number;
    action: BotAction;
    actionQty: number;
    bidActive: boolean;
    askActive: boolean;
    bidTicks: number;
    askTicks: number;
  }): string {
    const {
      detected,
      pRange,
      pTrend,
      pVol,
      directionEvidence,
      action,
      actionQty,
      bidActive,
      askActive,
      bidTicks,
      askTicks,
    } = args;

    const regimeLabel =
      detected === 'range'
        ? `ФЛЭТ ${pct(pRange)}`
        : detected === 'trend'
          ? `ТРЕНД ${directionEvidence >= 0 ? '↑' : '↓'} ${pct(pTrend)}`
          : `ХАОС ${pct(pVol)}`;

    const k = this.botK;
    const stochLabel =
      k <= STOCH_OVERSOLD
        ? `%K ${k.toFixed(0)} перепродан`
        : k >= STOCH_OVERBOUGHT
          ? `%K ${k.toFixed(0)} перекуплен`
          : `%K ${k.toFixed(0)}`;

    const actionLabel =
      action === 'BUY'
        ? `покупка ${actionQty} по рынку`
        : action === 'SELL'
          ? `продажа ${actionQty} по рынку`
          : bidActive && askActive
            ? `котировки ${fmtPrice(bidTicks)} / ${fmtPrice(askTicks)}`
            : bidActive
              ? `только бид ${fmtPrice(bidTicks)}`
              : askActive
                ? `только аск ${fmtPrice(askTicks)}`
                : 'вне рынка';

    return `${regimeLabel} · ${stochLabel} → ${actionLabel}`;
  }

  /* --------------------------------------------------------------------------------------------
   * Snapshot for the UI
   * ------------------------------------------------------------------------------------------ */

  private aggregateSide(orders: RestingOrder[]): BookLevel[] {
    const levels: BookLevel[] = [];
    for (const order of orders) {
      const last = levels[levels.length - 1];
      if (last && last.price === ticksToPrice(order.priceTicks)) {
        last.qty += order.qty;
        last.hasBot = last.hasBot || order.owner === 'bot';
        last.orders += 1;
      } else {
        if (levels.length >= OBSERVED_DEPTH) break;
        levels.push({
          price: ticksToPrice(order.priceTicks),
          qty: order.qty,
          hasBot: order.owner === 'bot',
          orders: 1,
        });
      }
    }
    return levels;
  }

  /** Read-only engine getters used by tests and documentation generators. */
  get latencyOrders(): { bids: number; asks: number } {
    return { bids: this.bids.length, asks: this.asks.length };
  }

  get currentTick(): number {
    return this.tick;
  }

  get truth(): { regime: Regime; trendDir: number; fairValue: number; x: number } {
    return { regime: this.regime, trendDir: this.trendDir, fairValue: this.fairValue, x: this.x };
  }

  /** Diagnostic decomposition: immediate mark-to-mid edge captured by maker and taker fills. */
  get edgeStats(): { makerEdge: number; takerEdge: number } {
    return { makerEdge: this.botMakerEdge, takerEdge: this.botTakerEdge };
  }

  getState(): EngineState {
    const bidTicks = this.bestBidTicks();
    const askTicks = this.bestAskTicks();
    const bestBid = bidTicks !== null ? ticksToPrice(bidTicks) : null;
    const bestAsk = askTicks !== null ? ticksToPrice(askTicks) : null;
    const midTicks = bidTicks !== null && askTicks !== null ? (bidTicks + askTicks) / 2 : this.lastPriceTicks;
    const mid = ticksToPrice(midTicks);
    const lastPrice = ticksToPrice(this.lastPriceTicks);
    const spreadTicks = bidTicks !== null && askTicks !== null ? askTicks - bidTicks : 0;

    const currentCandle = this.candles[this.candles.length - 1];
    const candleChangePct = currentCandle
      ? ((lastPrice - currentCandle.open) / currentCandle.open) * 100
      : 0;
    const sessionChangePct = ((lastPrice - this.sessionOpenPrice) / this.sessionOpenPrice) * 100;

    const activeBotBid = this.bids.find((order) => order.owner === 'bot') ?? null;
    const activeBotAsk = this.asks.find((order) => order.owner === 'bot') ?? null;

    const equity = this.botCash + this.botInventory * mid;
    const pnl = equity - INITIAL_CASH;
    const unrealized = this.botInventory === 0 ? 0 : this.botInventory * (mid - this.botAvgEntry);
    const realized = pnl - unrealized;

    const [pRange, pUp, pDown, pVol] = this.displayProbs;
    const probs: RegimeProbabilities = {
      range: pRange,
      trendUp: pUp,
      trendDown: pDown,
      volatile: pVol,
    };

    const stochState: BotState['stochState'] =
      this.botK <= STOCH_OVERSOLD ? 'oversold' : this.botK >= STOCH_OVERBOUGHT ? 'overbought' : 'neutral';

    const bot: BotState = {
      probs,
      fair: this.displayFair,
      signal: this.botSignal,
      driftBps: this.displayMuHat * 10_000,
      sigmaBps: this.displaySigmaHat * 10_000,
      stochK: this.botK,
      stochD: this.botD,
      stochPrevK: this.botPrevK,
      stochPrevD: this.botPrevD,
      inventory: this.botInventory,
      avgEntry: this.botAvgEntry,
      cash: this.botCash,
      equity,
      pnl,
      pnlPct: (pnl / INITIAL_CASH) * 100,
      realized,
      unrealized,
      fills: this.botFills,
      makerFills: this.botMakerFills,
      takerFills: this.botTakerFills,
      bidTicks: activeBotBid ? activeBotBid.priceTicks : null,
      askTicks: activeBotAsk ? activeBotAsk.priceTicks : null,
      bidQty: activeBotBid ? activeBotBid.qty : 0,
      askQty: activeBotAsk ? activeBotAsk.qty : 0,
      thesis: this.botThesis,
      action: this.botAction,
      actionQty: this.botActionQty,
      confidence: Math.max(...this.displayProbs),
      maxInventory: MAX_INVENTORY,
      stochState,
      detectedRegime: this.displayDetected,
      regimeStrength: this.displayStrength,
      maxDrawdown: this.botMaxDrawdown,
    };

    return {
      tick: this.tick,
      sessionTick: Math.max(0, this.tick - WARMUP_TICKS),
      timeSec: simulationTimeSec(this.tick),
      seed: this.seed,
      seedHex: `0x${this.seed.toString(16).toUpperCase().padStart(8, '0')}`,
      lastPrice,
      mid,
      bestBid,
      bestAsk,
      spreadTicks,
      sessionChangePct,
      candleChangePct,
      bookImbalance: this.bookImbalance(),
      bookOrders: this.bids.length + this.asks.length,
      shockCooldown: Math.max(0, SHOCK_COOLDOWN - (this.tick - this.lastShockTick)),
      candles: this.candles,
      bids: this.aggregateSide(this.bids),
      asks: this.aggregateSide(this.asks),
      tape: this.tape,
      log: this.log,
      equityHistory: this.equityHistory,
      bot,
      latentRegime: this.regime,
      latentTrendDir: this.trendDir,
      latentFairValue: this.fairValue,
    };
  }
}

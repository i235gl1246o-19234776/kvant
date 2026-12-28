import { describe, expect, it } from 'vitest';
import { MarketEngine } from './engine';
import {
  INITIAL_CASH,
  MAX_INVENTORY,
  TICKS_PER_CANDLE,
  WARMUP_CANDLES,
  WARMUP_TICKS,
} from './constants';
import { stochasticSeries, stochasticSnapshot } from './stochastic';
import { hashSeed } from './rng';
import type { EngineState } from './types';

const advance = (engine: MarketEngine, ticks: number) => {
  for (let i = 0; i < ticks; i += 1) engine.step();
  return engine.getState();
};

describe('MarketEngine determinism', () => {
  it('reproduces the same session from the same seed', () => {
    const a = advance(new MarketEngine(12345), 250);
    const b = advance(new MarketEngine(12345), 250);
    expect(a.lastPrice).toBe(b.lastPrice);
    expect(a.bot.pnl).toBe(b.bot.pnl);
    expect(a.bot.inventory).toBe(b.bot.inventory);
    expect(a.bot.fills).toBe(b.bot.fills);
    expect(a.bot.probs).toEqual(b.bot.probs);
    expect(a.tape.map((trade) => trade.id)).toEqual(b.tape.map((trade) => trade.id));
  });

  it('produces different paths for different seeds', () => {
    const a = advance(new MarketEngine(1), 120);
    const b = advance(new MarketEngine(2), 120);
    expect(a.lastPrice).not.toBe(b.lastPrice);
  });

  it('hashes text seeds to stable uint32 values', () => {
    expect(hashSeed('kvant')).toBe(hashSeed('kvant'));
    expect(hashSeed('kvant')).not.toBe(hashSeed('kvant-lab'));
  });
});

describe('MarketEngine invariants', () => {
  it('warms up on exactly WARMUP_CANDLES closed candles and opens at 09:30', () => {
    const engine = new MarketEngine(7);
    const state = engine.getState();
    expect(state.tick).toBe(WARMUP_TICKS);
    expect(state.candles).toHaveLength(WARMUP_CANDLES);
    expect(state.timeSec).toBe(9 * 3600 + 30 * 60);
    expect(state.sessionTick).toBe(0);
    // Warm-up calibrates the filter, but every live session starts with a clean account.
    expect(state.bot.inventory).toBe(0);
    expect(state.bot.fills).toBe(0);
    expect(state.bot.pnl).toBe(0);
    expect(state.equityHistory).toHaveLength(1);
    expect(state.tape).toHaveLength(0);
  });

  it('matches incoming orders by price-time priority', () => {
    type Internals = {
      bids: unknown[];
      asks: unknown[];
      addResting: (side: 'buy' | 'sell', priceTicks: number, qty: number, owner: 'background' | 'bot') => void;
      submitMarket: (side: 'buy' | 'sell', qty: number, owner: 'noise' | 'bot') => void;
      getState: () => EngineState;
    };
    const engine = new MarketEngine(1);
    const internals = engine as unknown as Internals;
    internals.bids.length = 0;
    internals.asks.length = 0;

    internals.addResting('sell', 10005, 3, 'background');
    internals.addResting('sell', 10002, 2, 'background'); // best price, earliest time
    internals.addResting('sell', 10002, 2, 'bot'); // same price, later in queue

    internals.submitMarket('buy', 3, 'noise');
    let state = internals.getState();
    expect(state.bestAsk).toBe(100.02);
    expect(state.asks[0]).toMatchObject({ price: 100.02, qty: 1, hasBot: true });
    // Price priority: 100.02 is hit before 100.05. Time priority: background order fills first.
    expect(state.tape).toHaveLength(2);
    expect(state.tape[1]).toMatchObject({ price: 100.02, qty: 2, bot: false });
    expect(state.tape[0]).toMatchObject({ price: 100.02, qty: 1, bot: true, botSide: 'sell', botRole: 'maker' });
    expect(state.bot.inventory).toBe(-1);

    internals.submitMarket('buy', 1, 'noise');
    state = internals.getState();
    expect(state.bestAsk).toBe(100.05);
    expect(state.bot.inventory).toBe(-2);

    internals.submitMarket('buy', 2, 'noise');
    state = internals.getState();
    expect(state.asks[0]).toMatchObject({ price: 100.05, qty: 1 });
    expect(state.tape[0]).toMatchObject({ price: 100.05, qty: 2 });
  });

  it('keeps the book uncrossed with valid candles and account identities for 3,000 ticks', () => {
    const engine = new MarketEngine(2026);
    for (let i = 0; i < 3000; i += 1) {
      engine.step();
      const s = engine.getState();
      expect(s.bestBid).not.toBeNull();
      expect(s.bestAsk).not.toBeNull();
      expect(s.bestBid!).toBeLessThan(s.bestAsk!);
      expect(s.spreadTicks).toBeGreaterThanOrEqual(1);
      for (const level of s.bids) expect(level.price).toBeLessThan(s.bestAsk!);
      for (const level of s.asks) expect(level.price).toBeGreaterThan(s.bestBid!);
      for (const level of [...s.bids, ...s.asks]) {
        expect(level.qty).toBeGreaterThan(0);
        expect(Number.isInteger(level.qty)).toBe(true);
      }

      expect(s.bot.equity).toBeCloseTo(s.bot.cash + s.bot.inventory * s.mid, 6);
      expect(s.bot.realized + s.bot.unrealized).toBeCloseTo(s.bot.pnl, 6);
      expect(s.bot.fills).toBe(s.bot.makerFills + s.bot.takerFills);
      expect(s.bot.probs.range + s.bot.probs.trendUp + s.bot.probs.trendDown + s.bot.probs.volatile).toBeCloseTo(1, 8);

      const candle = s.candles[s.candles.length - 1];
      expect(candle.low).toBeLessThanOrEqual(candle.open);
      expect(candle.low).toBeLessThanOrEqual(candle.close);
      expect(candle.high).toBeGreaterThanOrEqual(candle.open);
      expect(candle.high).toBeGreaterThanOrEqual(candle.close);
      expect(candle.high).toBeGreaterThanOrEqual(candle.low);
      expect(candle.volume).toBeGreaterThanOrEqual(candle.buyVolume);
      if (i % TICKS_PER_CANDLE === 11) {
        expect(s.candles.length).toBeGreaterThanOrEqual(WARMUP_CANDLES);
      }
    }
  });

  it('trades actively as both maker and taker and keeps risk bounded over 4,000 ticks', () => {
    const engine = new MarketEngine(42);
    const state = advance(engine, 4000);
    expect(state.bot.fills).toBeGreaterThan(40);
    expect(state.bot.makerFills).toBeGreaterThan(10);
    expect(state.bot.takerFills).toBeGreaterThan(3);
    expect(state.tape.length).toBeGreaterThan(0);
    expect(state.equityHistory.length).toBeGreaterThan(1000);
    expect(Number.isFinite(state.bot.pnl)).toBe(true);
    expect(Math.abs(state.bot.inventory)).toBeLessThanOrEqual(MAX_INVENTORY);
    expect(state.bot.maxDrawdown).toBeGreaterThanOrEqual(0);
    expect(state.bot.pnl).toBeGreaterThan(-INITIAL_CASH);
    expect(engine.edgeStats.makerEdge).toBeGreaterThan(0);
  });

  it('keeps the account positive across several seeds over a long session', () => {
    for (const seed of [1, 7, 42]) {
      const engine = new MarketEngine(seed);
      const state = advance(engine, 3000);
      expect(state.bot.pnl).toBeGreaterThan(0);
      expect(Math.abs(state.bot.inventory)).toBeLessThanOrEqual(MAX_INVENTORY);
      expect(state.bot.fills).toBeGreaterThan(100);
    }
  });

  it('reacts to injected shocks and enforces the shock cooldown', () => {
    const engine = new MarketEngine(99);
    advance(engine, 40);
    const before = engine.getState();
    expect(engine.injectShock(1)).toBe(true);
    expect(engine.injectShock(-1)).toBe(false);
    const after = engine.getState();
    expect(after.latentRegime).toBe('trend');
    expect(after.latentTrendDir).toBe(1);
    expect(after.latentFairValue).toBeGreaterThan(before.latentFairValue * 1.003);
    expect(after.lastPrice).toBeGreaterThan(before.lastPrice);
    expect(after.bot.inventory).toBeDefined();
    advance(engine, 16);
    const later = engine.getState();
    expect(later.bot.probs.trendUp + later.bot.probs.trendDown).toBeGreaterThan(0.35);
  });
});

describe('Stochastic oscillator', () => {
  it('returns 50 for a flat market after warm-up', () => {
    const bars = Array.from({ length: 30 }, () => ({ high: 101, low: 99, close: 100 }));
    const snap = stochasticSnapshot(bars);
    expect(snap.k).toBeCloseTo(50, 8);
    expect(snap.d).toBeCloseTo(50, 8);
  });

  it('prints 100 at the top of the range and 0 at the bottom', () => {
    const rising = Array.from({ length: 30 }, (_, i) => ({ high: 100 + i, low: 99 + i, close: 100 + i }));
    const falling = Array.from({ length: 30 }, (_, i) => ({ high: 130 - i, low: 129 - i, close: 129 - i }));
    expect(stochasticSnapshot(rising).k).toBeCloseTo(100, 8);
    expect(stochasticSnapshot(falling).k).toBeCloseTo(0, 8);
  });

  it('keeps NaN for warm-up entries and aligns arrays with input', () => {
    const bars = Array.from({ length: 25 }, (_, i) => ({ high: 102 + i, low: 98 + i, close: 100 + i }));
    const { k, d } = stochasticSeries(bars, 14, 3, 3);
    expect(k).toHaveLength(25);
    expect(d).toHaveLength(25);
    // fast %K starts at index 13, slow %K (SMA 3) at 15, %D (SMA 3 of slow %K) at 17.
    expect(Number.isNaN(k[14])).toBe(true);
    expect(Number.isNaN(k[15])).toBe(false);
    expect(Number.isNaN(d[16])).toBe(true);
    expect(Number.isNaN(d[17])).toBe(false);
  });
});

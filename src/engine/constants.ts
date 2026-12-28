/** Core simulation constants. All prices in the UI are in USD; the engine quotes on a cent grid. */

export const TICK_SIZE = 0.01;
export const TICKS_PER_CANDLE = 12;
export const TICK_SECONDS = 5;
export const WARMUP_CANDLES = 132;
export const WARMUP_TICKS = WARMUP_CANDLES * TICKS_PER_CANDLE;

/** Simulated wall-clock at the first live tick (09:30). Warm-up candles fill the two hours before it. */
export const SESSION_OPEN_SEC = 9 * 3600 + 30 * 60;
export const SESSION_START_SEC = SESSION_OPEN_SEC - WARMUP_CANDLES * 60;

export const INITIAL_PRICE = 100;
export const INITIAL_CASH = 10_000;
export const MAX_INVENTORY = 12;

export const BOOK_DEPTH = 12;
export const OBSERVED_DEPTH = 7;
export const DECISION_INTERVAL = 2;
export const TAKER_COOLDOWN = 6;
export const SHOCK_COOLDOWN = 5;
export const STOCH_OVERSOLD = 25;
export const STOCH_OVERBOUGHT = 75;

export const MAX_CANDLES = 600;
export const TAPE_LIMIT = 90;
export const LOG_LIMIT = 70;
export const EQUITY_LIMIT = 6000;

/** Base tick duration at 1x; the UI speed control divides it. */
export const BASE_TICK_MS = 600;
export const SPEEDS = [1, 2, 4, 8] as const;
export type Speed = (typeof SPEEDS)[number];

export const simulationTimeSec = (tick: number): number =>
  SESSION_START_SEC +
  Math.floor(tick / TICKS_PER_CANDLE) * 60 +
  (tick % TICKS_PER_CANDLE) * TICK_SECONDS;

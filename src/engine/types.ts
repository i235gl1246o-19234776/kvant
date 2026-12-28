export type Side = 'buy' | 'sell';
export type Regime = 'range' | 'trend' | 'volatile';
export type Owner = 'background' | 'bot' | 'noise';
export type BotAction = 'BUY' | 'SELL' | 'QUOTE' | 'WAIT';
export type BotFillRole = 'maker' | 'taker';

export interface Candle {
  bucket: number;
  timeSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVolume: number;
  botBuyVolume: number;
  botSellVolume: number;
}

export interface BookLevel {
  price: number;
  qty: number;
  hasBot: boolean;
  orders: number;
}

export interface TradeRecord {
  id: number;
  tick: number;
  timeSec: number;
  price: number;
  qty: number;
  side: Side;
  bot: boolean;
  botSide?: Side;
  botRole?: BotFillRole;
}

export type LogKind = 'system' | 'shock' | 'regime' | 'trade' | 'fill';

export interface LogEvent {
  id: number;
  tick: number;
  timeSec: number;
  kind: LogKind;
  text: string;
}

export interface EquityPoint {
  tick: number;
  pnl: number;
  equity: number;
}

export interface RegimeProbabilities {
  range: number;
  trendUp: number;
  trendDown: number;
  volatile: number;
}

export interface BotState {
  probs: RegimeProbabilities;
  fair: number;
  signal: number;
  driftBps: number;
  sigmaBps: number;
  stochK: number;
  stochD: number;
  stochPrevK: number;
  stochPrevD: number;
  inventory: number;
  avgEntry: number;
  cash: number;
  equity: number;
  pnl: number;
  pnlPct: number;
  realized: number;
  unrealized: number;
  fills: number;
  makerFills: number;
  takerFills: number;
  bidTicks: number | null;
  askTicks: number | null;
  bidQty: number;
  askQty: number;
  thesis: string;
  action: BotAction;
  actionQty: number;
  confidence: number;
  maxInventory: number;
  stochState: 'oversold' | 'overbought' | 'neutral';
  detectedRegime: Regime;
  regimeStrength: number;
  maxDrawdown: number;
}

export interface EngineState {
  tick: number;
  sessionTick: number;
  timeSec: number;
  seed: number;
  seedHex: string;
  lastPrice: number;
  mid: number;
  bestBid: number | null;
  bestAsk: number | null;
  spreadTicks: number;
  sessionChangePct: number;
  candleChangePct: number;
  bookImbalance: number;
  bookOrders: number;
  shockCooldown: number;
  candles: Candle[];
  bids: BookLevel[];
  asks: BookLevel[];
  tape: TradeRecord[];
  log: LogEvent[];
  equityHistory: EquityPoint[];
  bot: BotState;
  latentRegime: Regime;
  latentTrendDir: number;
  latentFairValue: number;
}

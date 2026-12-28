export interface StochasticSeries {
  k: number[];
  d: number[];
}

type Bar = { high: number; low: number; close: number };

const smaAt = (values: number[], index: number, length: number): number => {
  if (index < length - 1) return Number.NaN;
  let sum = 0;
  for (let j = index - length + 1; j <= index; j += 1) {
    const value = values[j];
    if (!Number.isFinite(value)) return Number.NaN;
    sum += value;
  }
  return sum / length;
};

/**
 * Slow stochastic oscillator (Lane):
 *   fast %K_i = 100 * (C_i - LL_n) / (HH_n - LL_n)
 *   slow %K_i = SMA(fast %K, smoothK)
 *   %D_i      = SMA(slow %K, smoothD)
 * Arrays are aligned with the input bars; warm-up entries are NaN.
 */
export function stochasticSeries(
  bars: Bar[],
  period = 14,
  smoothK = 3,
  smoothD = 3,
): StochasticSeries {
  const n = bars.length;
  const k = new Array<number>(n).fill(Number.NaN);
  const d = new Array<number>(n).fill(Number.NaN);
  if (n === 0) return { k, d };

  const fast = new Array<number>(n).fill(Number.NaN);
  for (let i = period - 1; i < n; i += 1) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      if (bars[j].high > highest) highest = bars[j].high;
      if (bars[j].low < lowest) lowest = bars[j].low;
    }
    const rangeValue = highest - lowest;
    fast[i] = rangeValue > 1e-12 ? (100 * (bars[i].close - lowest)) / rangeValue : 50;
  }

  for (let i = 0; i < n; i += 1) {
    k[i] = smaAt(fast, i, smoothK);
  }
  for (let i = 0; i < n; i += 1) {
    d[i] = smaAt(k, i, smoothD);
  }

  return { k, d };
}

/** Latest slow %K / %D with previous values, used by the agent and its chart. */
export function stochasticSnapshot(bars: Bar[], period = 14, smoothK = 3, smoothD = 3) {
  const { k, d } = stochasticSeries(bars, period, smoothK, smoothD);
  const n = bars.length;
  const pick = (arr: number[], offset: number, fallback: number) => {
    const value = arr[n - 1 - offset];
    return Number.isFinite(value) ? value : fallback;
  };
  const currentK = pick(k, 0, 50);
  const currentD = pick(d, 0, 50);
  return {
    k: currentK,
    d: currentD,
    prevK: pick(k, 1, currentK),
    prevD: pick(d, 1, currentD),
  };
}

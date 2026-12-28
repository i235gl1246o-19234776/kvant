import { useMemo } from 'react';
import {
  STOCH_OVERBOUGHT,
  STOCH_OVERSOLD,
} from '../engine/constants';
import { stochasticSeries } from '../engine/stochastic';
import type { EngineState } from '../engine/types';
import { useElementSize } from '../hooks/useElementSize';
import { clamp } from '../lib/format';
import { COLORS } from '../lib/palette';

interface StochasticChartProps {
  state: EngineState;
}

const WINDOW = 96;
const M = { left: 6, right: 28, top: 9, bottom: 8 };

const buildLine = (points: Array<{ x: number; y: number }>): string => {
  let path = '';
  let started = false;
  for (const point of points) {
    if (!Number.isFinite(point.y)) {
      started = false;
      continue;
    }
    path += `${started ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)} `;
    started = true;
  }
  return path;
};

export function StochasticChart({ state }: StochasticChartProps) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const width = size.width;
  const height = size.height;
  const ready = width > 40 && height > 30;

  const series = useMemo(() => {
    const full = stochasticSeries(state.candles, 14, 3, 3);
    return {
      k: full.k.slice(-WINDOW),
      d: full.d.slice(-WINDOW),
    };
  }, [state.tick, state.candles]);

  const lastFinite = (arr: number[], fallback: number): number => {
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      if (Number.isFinite(arr[i])) return arr[i];
    }
    return fallback;
  };
  const kNow = lastFinite(series.k, 50);
  const dNow = lastFinite(series.d, 50);
  const badge = kNow <= STOCH_OVERSOLD ? 'oversold' : kNow >= STOCH_OVERBOUGHT ? 'overbought' : 'neutral';
  const badgeText = badge === 'oversold' ? 'ПЕРЕПРОДАН' : badge === 'overbought' ? 'ПЕРЕКУПЛЕН' : 'НЕЙТРАЛЬНО';

  const geo = useMemo(() => {
    const plotLeft = M.left;
    const plotRight = Math.max(M.left + 20, width - M.right);
    const plotTop = M.top;
    const plotBottom = Math.max(M.top + 20, height - M.bottom);
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;
    const count = series.k.length;
    const xAt = (index: number) =>
      count <= 1 ? plotLeft + plotW / 2 : plotLeft + (index / (count - 1)) * plotW;
    const yAt = (value: number) => plotTop + ((100 - clamp(value, 0, 100)) / 100) * plotH;

    const kPoints = series.k.map((value, index) => ({ x: xAt(index), y: yAt(value) }));
    const dPoints = series.d.map((value, index) => ({ x: xAt(index), y: yAt(value) }));
    const lastIndex = count - 1;

    return {
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      plotW,
      plotH,
      kPath: buildLine(kPoints),
      dPath: buildLine(dPoints),
      lastK: lastIndex >= 0 ? { x: xAt(lastIndex), y: yAt(kNow) } : null,
      lastD: lastIndex >= 0 ? { x: xAt(lastIndex), y: yAt(dNow) } : null,
      yAt,
    };
  }, [width, height, series, kNow, dNow]);

  const { plotLeft, plotRight, plotTop, plotBottom, plotW, plotH, kPath, dPath, lastK, lastD, yAt } = geo;

  return (
    <section className="panel panel--stoch" aria-label="Стохастический осциллятор 14-3-3">
      <div className="panel-head">
        <div className="panel-head-left">
          <h2 className="panel-title">СТОХАСТИК</h2>
          <span className="tag">14 · 3 · 3</span>
          <span className={`state-badge state-badge--${badge}`}>{badgeText}</span>
        </div>
        <div className="stoch-values">
          <span className="kv">
            <i className="dot dot--amber" />K <b>{kNow.toFixed(1)}</b>
          </span>
          <span className="kv">
            <i className="dot dot--blue" />D <b>{dNow.toFixed(1)}</b>
          </span>
        </div>
      </div>

      <div className="chart-wrap chart-wrap--small stoch-wrap" ref={ref}>
        {ready && (
          <svg
            className="chart-svg"
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Стохастический осциллятор: %K ${kNow.toFixed(1)}, %D ${dNow.toFixed(1)}, состояние ${badgeText.toLowerCase()}`}
          >
            <defs>
              <linearGradient id="stoch-k-glow" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={COLORS.amber} stopOpacity="0" />
                <stop offset="100%" stopColor={COLORS.amber} stopOpacity="0.16" />
              </linearGradient>
            </defs>

            {/* zones */}
            <rect x={plotLeft} y={yAt(100)} width={plotW} height={Math.max(0, yAt(80) - yAt(100))} fill={COLORS.down} opacity={0.055} />
            <rect x={plotLeft} y={yAt(20)} width={plotW} height={Math.max(0, yAt(0) - yAt(20))} fill={COLORS.up} opacity={0.055} />
            <rect x={plotLeft} y={yAt(80)} width={plotW} height={Math.max(0, yAt(20) - yAt(80))} fill={COLORS.panelSoft} opacity={0.35} />

            {/* grid lines */}
            {[80, 50, 20].map((value) => {
              const y = yAt(value);
              return (
                <g key={`stoch-grid-${value}`}>
                  <line
                    x1={plotLeft}
                    x2={plotRight}
                    y1={y}
                    y2={y}
                    stroke={value === 50 ? COLORS.gridSoft : COLORS.grid}
                    strokeWidth={1}
                    strokeDasharray={value === 50 ? '2 5' : '4 4'}
                  />
                  <text
                    x={plotRight + 6}
                    y={y + 3.2}
                    fill={value === 50 ? COLORS.faint : COLORS.muted}
                    fontSize={9}
                    fontFamily="var(--font-mono)"
                  >
                    {value}
                  </text>
                </g>
              );
            })}
            <line x1={plotLeft} x2={plotRight} y1={plotBottom} y2={plotBottom} stroke={COLORS.grid} />
            <rect x={plotLeft} y={plotTop} width={plotW} height={plotH} fill="url(#stoch-k-glow)" opacity={0.6} />

            {/* %K and %D */}
            <path d={kPath} fill="none" stroke={COLORS.amber} strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round" />
            <path d={dPath} fill="none" stroke={COLORS.blue} strokeWidth={1.35} strokeLinejoin="round" strokeLinecap="round" opacity={0.9} />

            {lastK && (
              <>
                <circle cx={lastK.x} cy={lastK.y} r={6.5} fill={COLORS.amber} opacity={0.18} className="live-pulse" />
                <circle cx={lastK.x} cy={lastK.y} r={2.6} fill={COLORS.amber} stroke="#0b0f14" strokeWidth={1.1} />
              </>
            )}
            {lastD && <circle cx={lastD.x} cy={lastD.y} r={2.1} fill={COLORS.blue} stroke="#0b0f14" strokeWidth={1} />}
          </svg>
        )}
      </div>
      <div className="stoch-foot">
        <span>
          <i className="dot dot--amber" /> %K — медленный
        </span>
        <span>
          <i className="dot dot--blue" /> %D — сигнальная
        </span>
        <span className="stoch-foot__hint">зоны 25 / 75</span>
      </div>
    </section>
  );
}

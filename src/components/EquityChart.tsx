import { useMemo } from 'react';
import { simulationTimeSec } from '../engine/constants';
import type { EngineState } from '../engine/types';
import { useElementSize } from '../hooks/useElementSize';
import {
  clamp,
  fmtInt,
  fmtMoneySigned,
  fmtSigned,
  fmtSignedPct,
  fmtTime,
} from '../lib/format';
import { COLORS } from '../lib/palette';

interface EquityChartProps {
  state: EngineState;
}

const WINDOW = 300;
const M = { left: 6, right: 48, top: 10, bottom: 17 };

const tickLabel = (value: number): string => {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 1 : 2;
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}$${abs.toFixed(digits)}`;
};

export function EquityChart({ state }: EquityChartProps) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const bot = state.bot;
  const width = size.width;
  const height = size.height;
  const ready = width > 40 && height > 30;

  const visible = state.equityHistory.slice(-WINDOW);
  const pnlUp = bot.pnl >= 0;
  const pnlClass = Math.abs(bot.pnl) < 0.005 ? 'is-flat' : pnlUp ? 'is-up' : 'is-down';

  const geo = useMemo(() => {
    const plotLeft = M.left;
    const plotRight = Math.max(M.left + 20, width - M.right);
    const plotTop = M.top;
    const plotBottom = Math.max(M.top + 16, height - M.bottom);
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;

    let lo = 0;
    let hi = 0;
    for (const point of visible) {
      if (point.pnl < lo) lo = point.pnl;
      if (point.pnl > hi) hi = point.pnl;
    }
    const span = Math.max(hi - lo, 0.4);
    const yMin = lo - span * 0.14;
    const yMax = hi + span * 0.14;

    const n = visible.length;
    const xAt = (index: number) => (n <= 1 ? plotLeft + plotW / 2 : plotLeft + (index / (n - 1)) * plotW);
    const yAt = (value: number) => plotTop + ((yMax - value) / (yMax - yMin)) * plotH;

    let line = '';
    for (let i = 0; i < n; i += 1) {
      line += `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(2)} ${yAt(visible[i].pnl).toFixed(2)} `;
    }
    let area = '';
    if (n > 0) {
      area = `${line}L ${xAt(n - 1).toFixed(2)} ${plotBottom.toFixed(2)} L ${xAt(0).toFixed(2)} ${plotBottom.toFixed(2)} Z`;
    }
    const lastPoint = n > 0 ? { x: xAt(n - 1), y: yAt(visible[n - 1].pnl), pnl: visible[n - 1].pnl } : null;
    return { plotLeft, plotRight, plotTop, plotBottom, plotW, plotH, yMin, yMax, xAt, yAt, line, area, lastPoint };
  }, [width, height, visible]);

  const { plotLeft, plotRight, plotTop, plotBottom, yAt, xAt, line, area, lastPoint } = geo;
  const zeroY = clamp(yAt(0), plotTop, plotBottom);
  const lastY = lastPoint ? clamp(lastPoint.y, plotTop + 7, plotBottom - 7) : zeroY;
  const seriesColor = pnlUp ? COLORS.up : COLORS.down;

  const timeMarks = useMemo(() => {
    const n = visible.length;
    if (n === 0) return [];
    const indexes = Array.from(new Set([0, Math.floor((n - 1) / 2), n - 1]));
    return indexes.map((index) => ({
      index,
      label: fmtTime(simulationTimeSec(visible[index].tick), false),
    }));
  }, [visible]);

  return (
    <section className="panel panel--equity" aria-label="Кривая доходности торгового бота">
      <div className="panel-head">
        <div className="panel-head-left">
          <h2 className="panel-title">P&amp;L БОТА</h2>
          <span className="tag">MARK-TO-MARKET</span>
        </div>
        <div className="pnl-head-right">
          <span className={`pnl-big num ${pnlClass}`}>{fmtMoneySigned(bot.pnl)}</span>
          <span className={`delta-badge delta-badge--sm ${pnlClass}`}>{fmtSignedPct(bot.pnlPct)}</span>
        </div>
      </div>

      <div className="stat-strip stat-strip--4">
        <div className="stat-cell">
          <span className="stat-label">РЕАЛ.</span>
          <span className={`stat-value num ${bot.realized >= 0 ? 'is-up' : 'is-down'}`}>
            {fmtMoneySigned(bot.realized)}
          </span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">НЕРЕАЛ.</span>
          <span className={`stat-value num ${bot.unrealized >= 0 ? 'is-up' : 'is-down'}`}>
            {fmtMoneySigned(bot.unrealized)}
          </span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">МАКС. ПРОСАДКА</span>
          <span className="stat-value num is-down">{fmtMoneySigned(-bot.maxDrawdown)}</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">СДЕЛКИ</span>
          <span className="stat-value num">
            {fmtInt(bot.fills)}
            <i className="stat-sub"> m{fmtInt(bot.makerFills)} · t{fmtInt(bot.takerFills)}</i>
          </span>
        </div>
      </div>

      <div className="chart-wrap chart-wrap--small" ref={ref}>
        {ready && (
          <svg
            className="chart-svg"
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`P&L бота ${fmtMoneySigned(bot.pnl)}, ${fmtSigned(bot.pnlPct)}% за сессию`}
          >
            <defs>
              <linearGradient id="equity-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={seriesColor} stopOpacity="0.3" />
                <stop offset="100%" stopColor={seriesColor} stopOpacity="0" />
              </linearGradient>
            </defs>

            {[geo.yMax, 0, geo.yMin].map((value, index) => {
              const y = clamp(yAt(value), plotTop, plotBottom);
              const isZero = index === 1;
              return (
                <g key={`eq-grid-${index}`}>
                  <line
                    x1={plotLeft}
                    x2={plotRight}
                    y1={y}
                    y2={y}
                    stroke={isZero ? '#2b3745' : COLORS.gridSoft}
                    strokeWidth={1}
                    strokeDasharray={isZero ? '3 4' : undefined}
                  />
                  {Math.abs(y - lastY) > 9 && (
                    <text
                      x={plotRight + 7}
                      y={y + 3.3}
                      fill={COLORS.muted}
                      fontSize={9}
                      fontFamily="var(--font-mono)"
                    >
                      {tickLabel(value)}
                    </text>
                  )}
                </g>
              );
            })}

            {timeMarks.map((mark, index) => (
              <text
                key={`eq-time-${mark.index}`}
                x={clamp(xAt(mark.index), plotLeft + 12, plotRight - 14)}
                y={plotBottom + 13}
                textAnchor={index === 0 ? 'start' : index === timeMarks.length - 1 ? 'end' : 'middle'}
                fill={COLORS.faint}
                fontSize={9}
                fontFamily="var(--font-mono)"
              >
                {mark.label}
              </text>
            ))}

            {visible.length > 1 && (
              <>
                <path d={area} fill="url(#equity-fill)" />
                <path
                  d={line}
                  fill="none"
                  stroke={seriesColor}
                  strokeWidth={1.8}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            )}

            {lastPoint && (
              <>
                <line
                  x1={plotLeft}
                  x2={plotRight}
                  y1={lastPoint.y}
                  y2={lastPoint.y}
                  stroke={seriesColor}
                  strokeOpacity={0.2}
                  strokeDasharray="2 4"
                />
                <circle cx={lastPoint.x} cy={lastPoint.y} r={7} fill={seriesColor} opacity={0.16} className="live-pulse" />
                <circle cx={lastPoint.x} cy={lastPoint.y} r={2.8} fill={seriesColor} stroke="#08100d" strokeWidth={1.2} />
                <rect x={plotRight + 3} y={lastY - 8.5} width={43} height={17} rx={4} fill={seriesColor} />
                <text
                  x={plotRight + 24.5}
                  y={lastY + 3.4}
                  textAnchor="middle"
                  fill="#06110d"
                  fontSize={9.5}
                  fontWeight={700}
                  fontFamily="var(--font-mono)"
                >
                  {fmtSigned(bot.pnl)}
                </text>
              </>
            )}

            {visible.length <= 1 && (
              <text
                x={(plotLeft + plotRight) / 2}
                y={(plotTop + plotBottom) / 2}
                textAnchor="middle"
                fill={COLORS.muted}
                fontSize={10.5}
                fontFamily="var(--font-mono)"
              >
                сбор первых тиков…
              </text>
            )}
          </svg>
        )}
      </div>
    </section>
  );
}

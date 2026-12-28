import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { TICK_SIZE, TICKS_PER_CANDLE } from '../engine/constants';
import type { Candle, EngineState } from '../engine/types';
import { useElementSize } from '../hooks/useElementSize';
import { clamp, fmt2, fmtCompact, fmtSignedPct, fmtTime } from '../lib/format';
import { COLORS } from '../lib/palette';

interface PriceChartProps {
  state: EngineState;
}

const LEFT = 10;
const AXIS_W = 58;
const TOP = 34;
const BOTTOM = 22;
const VOL_H = 24;
const VOL_GAP = 6;

const niceTicks = (min: number, max: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => min + ((max - min) * i) / (count - 1));

export function PriceChart({ state }: PriceChartProps) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const [hoverBucket, setHoverBucket] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  const width = size.width;
  const height = size.height;
  const ready = width > 60 && height > 60;

  const layout = useMemo(() => {
    const plotLeft = LEFT;
    const plotRight = Math.max(LEFT + 40, width - AXIS_W);
    const plotTop = TOP;
    const plotBottom = Math.max(TOP + 60, height - BOTTOM);
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;
    const priceBottom = plotBottom - (VOL_H + VOL_GAP);
    const priceH = Math.max(20, priceBottom - plotTop);

    const slotTarget = clamp(plotW / 86, 6.2, 14);
    const count = Math.max(12, Math.floor(plotW / slotTarget));
    const visible = state.candles.slice(-count);
    const slot = visible.length > 0 ? plotW / visible.length : slotTarget;
    const bodyW = clamp(slot * 0.64, 3, 9);

    const botBidPrice = state.bot.bidTicks !== null ? state.bot.bidTicks * TICK_SIZE : null;
    const botAskPrice = state.bot.askTicks !== null ? state.bot.askTicks * TICK_SIZE : null;

    let low = Infinity;
    let high = -Infinity;
    let maxVolume = 1;
    for (const candle of visible) {
      if (candle.low < low) low = candle.low;
      if (candle.high > high) high = candle.high;
      if (candle.volume > maxVolume) maxVolume = candle.volume;
    }
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
      low = state.lastPrice - 0.5;
      high = state.lastPrice + 0.5;
    }
    for (const value of [state.lastPrice, botBidPrice, botAskPrice]) {
      if (value === null) continue;
      if (value < low) low = value;
      if (value > high) high = value;
    }
    const rawSpan = Math.max(high - low, 0.03);
    const yMin = low - rawSpan * 0.09;
    const yMax = high + rawSpan * 0.09;
    const ySpan = yMax - yMin;

    const xAt = (index: number) => plotLeft + (index + 0.5) * slot;
    const yPrice = (price: number) => plotTop + ((yMax - price) / ySpan) * priceH;

    return {
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      plotW,
      plotH,
      priceBottom,
      priceH,
      visible,
      slot,
      bodyW,
      yMin,
      yMax,
      ySpan,
      xAt,
      yPrice,
      maxVolume,
      botBidPrice,
      botAskPrice,
    };
  }, [
    width,
    height,
    state.tick,
    state.candles,
    state.lastPrice,
    state.bot.bidTicks,
    state.bot.askTicks,
  ]);

  const {
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    priceBottom,
    visible,
    slot,
    bodyW,
    yMin,
    yMax,
    xAt,
    yPrice,
    maxVolume,
    botBidPrice,
    botAskPrice,
  } = layout;

  const liveCandle = visible[visible.length - 1];
  const hoverIndex = hoverBucket === null ? -1 : visible.findIndex((c) => c.bucket === hoverBucket);
  const hoveredCandle = hoverIndex >= 0 ? visible[hoverIndex] : null;
  const statCandle: Candle | undefined = hoveredCandle ?? liveCandle;
  const isHovering = hoveredCandle !== null && hoverY !== null;

  const lastY = clamp(yPrice(state.lastPrice), plotTop + 8, priceBottom - 8);
  const lastUp = state.candleChangePct >= 0;
  const lastColor = lastUp ? COLORS.up : COLORS.down;

  const gridValues = niceTicks(yMin, yMax, 5);
  const timeCandles = visible.filter((c) => c.bucket % 12 === 0);

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (
      visible.length === 0 ||
      x < plotLeft ||
      x > plotRight ||
      y < plotTop ||
      y > plotBottom
    ) {
      setHoverBucket(null);
      setHoverY(null);
      return;
    }
    const index = clamp(Math.floor((x - plotLeft) / slot), 0, visible.length - 1);
    setHoverBucket(visible[index].bucket);
    setHoverY(clamp(y, plotTop, priceBottom));
  };

  const clearHover = () => {
    setHoverBucket(null);
    setHoverY(null);
  };

  let bidLabelY = botBidPrice !== null ? clamp(yPrice(botBidPrice), plotTop + 12, priceBottom - 12) : null;
  let askLabelY = botAskPrice !== null ? clamp(yPrice(botAskPrice), plotTop + 12, priceBottom - 12) : null;
  if (bidLabelY !== null && askLabelY !== null) {
    const gap = Math.abs(bidLabelY - askLabelY);
    if (gap < 19) {
      const shift = (19 - gap) / 2;
      // Bid price is normally below ask price, i.e. larger y.
      if (bidLabelY >= askLabelY) {
        bidLabelY = clamp(bidLabelY + shift, plotTop + 12, priceBottom - 12);
        askLabelY = clamp(askLabelY - shift, plotTop + 12, priceBottom - 12);
      } else {
        bidLabelY = clamp(bidLabelY - shift, plotTop + 12, priceBottom - 12);
        askLabelY = clamp(askLabelY + shift, plotTop + 12, priceBottom - 12);
      }
    }
  }

  const hoverPrice =
    hoverY !== null ? yMax - ((hoverY - plotTop) / Math.max(1, priceBottom - plotTop)) * (yMax - yMin) : null;

  const tooltipLeft = hoveredCandle
    ? clamp(
        xAt(hoverIndex) < width / 2 ? xAt(hoverIndex) + 14 : xAt(hoverIndex) - 196,
        8,
        Math.max(8, width - 192),
      )
    : 0;

  const changeUp = state.sessionChangePct >= 0;

  return (
    <section className="panel panel--price" aria-label="График цены KVNT/USD">
      <div className="panel-head price-head">
        <div className="panel-head-left">
          <h2 className="panel-title">ГРАФИК ЦЕНЫ</h2>
          <span className="tag tag--instrument">KVNT/USD</span>
          <span className="head-note">свечи · 12 тиков = 1 мин</span>
        </div>
        <div className="price-head-right">
          <span className="head-note">ПОСЛЕДНЯЯ</span>
          <span className="last-price">{fmt2(state.lastPrice)}</span>
          <span className={`delta-badge ${changeUp ? 'is-up' : 'is-down'}`}>
            {fmtSignedPct(state.sessionChangePct)}
          </span>
          <span className="head-note head-note--wide">за сессию</span>
        </div>
      </div>

      <div className="chart-wrap" ref={ref}>
        {ready && liveCandle && (
          <>
            <div className="chart-ohlc" aria-hidden="true">
              <span>
                <i>ОТКР</i> <b>{fmt2(statCandle!.open)}</b>
              </span>
              <span>
                <i>МАКС</i> <b className="is-up">{fmt2(statCandle!.high)}</b>
              </span>
              <span>
                <i>МИН</i> <b className="is-down">{fmt2(statCandle!.low)}</b>
              </span>
              <span>
                <i>ЗАКР</i> <b>{fmt2(statCandle!.close)}</b>
              </span>
              <span>
                <i>ОБЪЁМ</i> <b>{fmtCompact(statCandle!.volume)}</b>
              </span>
              <span className="chart-legend">
                <i className="tri tri--up" /> покупка бота
                <i className="tri tri--down" /> продажа бота
              </span>
            </div>

            <svg
              className="chart-svg"
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`Свечной график: последняя цена ${fmt2(state.lastPrice)}, изменение за сессию ${fmtSignedPct(state.sessionChangePct)}`}
              onPointerMove={handlePointerMove}
              onPointerLeave={clearHover}
            >
              <defs>
                <linearGradient id="vol-up" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.up} stopOpacity="0.45" />
                  <stop offset="100%" stopColor={COLORS.up} stopOpacity="0.08" />
                </linearGradient>
                <linearGradient id="vol-down" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.down} stopOpacity="0.45" />
                  <stop offset="100%" stopColor={COLORS.down} stopOpacity="0.08" />
                </linearGradient>
                <linearGradient id="live-zone" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor={COLORS.text} stopOpacity="0" />
                  <stop offset="100%" stopColor={COLORS.text} stopOpacity="0.035" />
                </linearGradient>
              </defs>

              {/* plot background and live zone */}
              <rect
                x={plotLeft}
                y={plotTop}
                width={Math.max(0, plotRight - plotLeft)}
                height={Math.max(0, plotBottom - plotTop)}
                fill="url(#live-zone)"
              />

              {/* horizontal grid + price axis */}
              {gridValues.map((value, index) => {
                const y = yPrice(value);
                return (
                  <g key={`grid-${index}`}>
                    <line
                      x1={plotLeft}
                      x2={plotRight}
                      y1={y}
                      y2={y}
                      stroke={COLORS.gridSoft}
                      strokeWidth={1}
                    />
                    {Math.abs(y - lastY) > 10 && (
                      <text
                        x={plotRight + 8}
                        y={y + 3.5}
                        fill={COLORS.muted}
                        fontSize={10}
                        fontFamily="var(--font-mono)"
                        className="num"
                      >
                        {value.toFixed(2)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* vertical grid + session time labels */}
              {timeCandles.map((candle) => {
                const index = visible.indexOf(candle);
                const x = xAt(index);
                return (
                  <g key={`time-${candle.bucket}`}>
                    <line
                      x1={x}
                      x2={x}
                      y1={plotTop}
                      y2={plotBottom}
                      stroke={COLORS.gridSoft}
                      strokeWidth={1}
                      strokeDasharray="2 5"
                    />
                    <text
                      x={x}
                      y={plotBottom + 15}
                      textAnchor="middle"
                      fill={COLORS.muted}
                      fontSize={9.5}
                      fontFamily="var(--font-mono)"
                    >
                      {fmtTime(candle.timeSec, false)}
                    </text>
                  </g>
                );
              })}

              {/* volume histogram */}
              {visible.map((candle, index) => {
                const up = candle.close >= candle.open;
                const h = Math.max(1, (candle.volume / maxVolume) * VOL_H);
                return (
                  <rect
                    key={`vol-${candle.bucket}`}
                    x={xAt(index) - bodyW / 2}
                    y={plotBottom - h}
                    width={bodyW}
                    height={h}
                    rx={0.8}
                    fill={up ? 'url(#vol-up)' : 'url(#vol-down)'}
                  />
                );
              })}
              <line
                x1={plotLeft}
                x2={plotRight}
                y1={plotBottom + 0.5}
                y2={plotBottom + 0.5}
                stroke={COLORS.grid}
              />

              {/* bot quote levels */}
              {botBidPrice !== null && (
                <g>
                  <line
                    x1={plotLeft}
                    x2={plotRight}
                    y1={yPrice(botBidPrice)}
                    y2={yPrice(botBidPrice)}
                    stroke={COLORS.up}
                    strokeWidth={1}
                    strokeDasharray="4 4"
                    opacity={0.7}
                  />
                  <g transform={`translate(${plotRight - 14 - 104}, ${(bidLabelY ?? 0) - 8})`}>
                    <rect width={104} height={16} rx={3} fill="#0b1016" stroke={COLORS.up} strokeOpacity={0.45} />
                    <circle cx={9} cy={8} r={2.2} fill={COLORS.up} />
                    <text
                      x={97}
                      y={11}
                      textAnchor="end"
                      fill={COLORS.up}
                      fontSize={9}
                      fontWeight={600}
                      letterSpacing="0.03em"
                      fontFamily="var(--font-mono)"
                    >
                      БОТ BID {fmt2(botBidPrice)}
                    </text>
                  </g>
                </g>
              )}
              {botAskPrice !== null && (
                <g>
                  <line
                    x1={plotLeft}
                    x2={plotRight}
                    y1={yPrice(botAskPrice)}
                    y2={yPrice(botAskPrice)}
                    stroke={COLORS.down}
                    strokeWidth={1}
                    strokeDasharray="4 4"
                    opacity={0.7}
                  />
                  <g transform={`translate(${plotRight - 14 - 104}, ${(askLabelY ?? 0) - 8})`}>
                    <rect width={104} height={16} rx={3} fill="#0b1016" stroke={COLORS.down} strokeOpacity={0.45} />
                    <circle cx={9} cy={8} r={2.2} fill={COLORS.down} />
                    <text
                      x={97}
                      y={11}
                      textAnchor="end"
                      fill={COLORS.down}
                      fontSize={9}
                      fontWeight={600}
                      letterSpacing="0.03em"
                      fontFamily="var(--font-mono)"
                    >
                      БОТ ASK {fmt2(botAskPrice)}
                    </text>
                  </g>
                </g>
              )}

              {/* candles */}
              {visible.map((candle, index) => {
                const x = xAt(index);
                const up = candle.close >= candle.open;
                const color = up ? COLORS.up : COLORS.down;
                const yHigh = yPrice(candle.high);
                const yLow = yPrice(candle.low);
                const yOpen = yPrice(candle.open);
                const yClose = yPrice(candle.close);
                const bodyTop = Math.min(yOpen, yClose);
                const bodyHeight = Math.max(1.4, Math.abs(yClose - yOpen));
                const isLast = index === visible.length - 1;
                const hasBuy = candle.botBuyVolume > 0;
                const hasSell = candle.botSellVolume > 0;
                const markerUpY = Math.min(priceBottom - 2, yLow + 9);
                const markerDownY = Math.max(plotTop + 5, yHigh - 9);
                return (
                  <g key={`candle-${candle.bucket}`} className={isLast ? 'candle-live' : undefined}>
                    <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1.15} />
                    <rect
                      x={x - bodyW / 2}
                      y={bodyTop}
                      width={bodyW}
                      height={bodyHeight}
                      rx={0.8}
                      fill={color}
                    />
                    {isLast && (
                      <>
                        <circle cx={x} cy={yClose} r={8} fill={color} opacity={0.14} className="live-pulse" />
                        <circle cx={x} cy={yClose} r={2.4} fill={color} />
                      </>
                    )}
                    {hasBuy && (
                      <path
                        d={`M ${x} ${markerUpY - 5} L ${x - 4.2} ${markerUpY + 1.8} L ${x + 4.2} ${markerUpY + 1.8} Z`}
                        fill={COLORS.up}
                        stroke="#07110d"
                        strokeWidth={0.8}
                      />
                    )}
                    {hasSell && (
                      <path
                        d={`M ${x} ${markerDownY + 5} L ${x - 4.2} ${markerDownY - 1.8} L ${x + 4.2} ${markerDownY - 1.8} Z`}
                        fill={COLORS.down}
                        stroke="#12080a"
                        strokeWidth={0.8}
                      />
                    )}
                  </g>
                );
              })}

              {/* last price / hovered price axis tag */}
              {!isHovering && (
                <g>
                  <line
                    x1={plotLeft}
                    x2={plotRight}
                    y1={lastY}
                    y2={lastY}
                    stroke={lastColor}
                    strokeOpacity={0.42}
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                  <rect x={plotRight + 3} y={lastY - 9} width={52} height={18} rx={4} fill={lastColor} />
                  <text
                    x={plotRight + 29}
                    y={lastY + 3.6}
                    textAnchor="middle"
                    fill="#06110d"
                    fontSize={10.5}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {fmt2(state.lastPrice)}
                  </text>
                </g>
              )}

              {/* crosshair */}
              {isHovering && hoveredCandle && hoverPrice !== null && (
                <g pointerEvents="none">
                  <line
                    x1={xAt(hoverIndex)}
                    x2={xAt(hoverIndex)}
                    y1={plotTop}
                    y2={plotBottom}
                    stroke={COLORS.textSoft}
                    strokeOpacity={0.45}
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={plotLeft}
                    x2={plotRight}
                    y1={hoverY!}
                    y2={hoverY!}
                    stroke={COLORS.textSoft}
                    strokeOpacity={0.45}
                    strokeDasharray="3 3"
                  />
                  <rect x={plotRight + 3} y={hoverY! - 9} width={52} height={18} rx={4} fill="#1b2530" stroke="#344150" />
                  <text
                    x={plotRight + 29}
                    y={hoverY! + 3.6}
                    textAnchor="middle"
                    fill={COLORS.text}
                    fontSize={10.5}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                  >
                    {hoverPrice.toFixed(2)}
                  </text>
                </g>
              )}
            </svg>

            {isHovering && hoveredCandle && (
              <div className="chart-tooltip" style={{ left: tooltipLeft }}>
                <div className="chart-tooltip__head">
                  <span>{fmtTime(hoveredCandle.timeSec, false)}</span>
                  <span className={hoveredCandle.close >= hoveredCandle.open ? 'is-up' : 'is-down'}>
                    {hoveredCandle.close >= hoveredCandle.open ? '▲ бычья' : '▼ медвежья'}
                  </span>
                </div>
                <div className="chart-tooltip__grid">
                  <span>ОТКР</span>
                  <b>{fmt2(hoveredCandle.open)}</b>
                  <span>МАКС</span>
                  <b className="is-up">{fmt2(hoveredCandle.high)}</b>
                  <span>МИН</span>
                  <b className="is-down">{fmt2(hoveredCandle.low)}</b>
                  <span>ЗАКР</span>
                  <b>{fmt2(hoveredCandle.close)}</b>
                  <span>ОБЪЁМ</span>
                  <b>{fmtCompact(hoveredCandle.volume)}</b>
                  <span>БОТ</span>
                  <b>
                    <i className="is-up">▲ {hoveredCandle.botBuyVolume}</i>{' '}
                    <i className="is-down">▼ {hoveredCandle.botSellVolume}</i>
                  </b>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      <span className="sr-only">
        Живая свеча формируется {TICKS_PER_CANDLE} тиков; последняя сделка {fmt2(state.lastPrice)}.
      </span>
    </section>
  );
}

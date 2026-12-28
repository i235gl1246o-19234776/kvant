import { TICK_SIZE } from '../engine/constants';
import type { BotAction, EngineState, Regime } from '../engine/types';
import { clamp, fmt2, fmtSigned } from '../lib/format';

interface AgentPanelProps {
  state: EngineState;
  running: boolean;
}

const GAUGE_RANGE = 15;

const regimeWord: Record<Regime, string> = {
  range: 'ФЛЭТ',
  trend: 'ТРЕНД',
  volatile: 'ХАОС',
};

const actionLabel: Record<BotAction, (qty: number) => string> = {
  BUY: (qty) => `BUY ${qty}`,
  SELL: (qty) => `SELL ${qty}`,
  QUOTE: () => 'ЛИМИТ',
  WAIT: () => 'ВНЕ РЫНКА',
};

const pct0 = (value: number): string => `${Math.round(value * 100)}%`;

export function AgentPanel({ state, running }: AgentPanelProps) {
  const bot = state.bot;
  const { probs } = bot;
  const pRange = probs.range;
  const pTrend = probs.trendUp + probs.trendDown;
  const pVol = probs.volatile;
  const fairDeltaCents = ((bot.fair - state.mid) / TICK_SIZE) * 1;
  const fairUp = fairDeltaCents >= 0;

  const invPosition = clamp(50 + (bot.inventory / GAUGE_RANGE) * 50, 0, 100);
  const invLeft = Math.min(50, invPosition);
  const invWidth = Math.abs(invPosition - 50);
  const invClass = bot.inventory > 0 ? 'is-up' : bot.inventory < 0 ? 'is-down' : 'is-flat';

  const action = bot.action;
  const actionClass = action.toLowerCase();
  const signalClass = bot.signal > 0.05 ? 'is-up' : bot.signal < -0.05 ? 'is-down' : 'is-flat';

  return (
    <section className="panel panel--agent" aria-label="ИИ-агент: вероятности режимов и тезис">
      <div className="panel-head">
        <div className="panel-head-left">
          <h2 className="panel-title">ИИ-АГЕНТ</h2>
          <span className="tag">HMM · STOCH · AS</span>
        </div>
        <span className={`agent-status ${running ? 'is-live' : 'is-paused'}`}>
          <i className="status-dot" />
          {running ? 'АКТИВЕН' : 'ПАУЗА'}
        </span>
      </div>

      <div className="agent-body">
        <div className="regime">
          <div
            className="regime-bar"
            role="img"
            aria-label={`Вероятности режимов: флэт ${pct0(pRange)}, тренд ${pct0(pTrend)}, хаос ${pct0(pVol)}`}
          >
            <span className="regime-seg regime-seg--range" style={{ width: `${pRange * 100}%` }} />
            <span className="regime-seg regime-seg--trend" style={{ width: `${pTrend * 100}%` }} />
            <span className="regime-seg regime-seg--vol" style={{ width: `${pVol * 100}%` }} />
          </div>
          <div className="regime-legend">
            <span className={bot.detectedRegime === 'range' ? 'is-dominant' : ''}>
              <i className="dot dot--blue" />
              ФЛЭТ <b>{pct0(pRange)}</b>
            </span>
            <span className={bot.detectedRegime === 'trend' ? 'is-dominant' : ''}>
              <i className="dot dot--violet" />
              ТРЕНД <b className="is-up">↑{pct0(probs.trendUp)}</b>
              <b className="is-down">↓{pct0(probs.trendDown)}</b>
            </span>
            <span className={bot.detectedRegime === 'volatile' ? 'is-dominant' : ''}>
              <i className="dot dot--amber" />
              ХАОС <b>{pct0(pVol)}</b>
            </span>
          </div>
        </div>

        <div className="agent-metrics">
          <div className="metric">
            <span className="metric-label">FAIR</span>
            <span className="metric-value num">{fmt2(bot.fair)}</span>
            <span className={`metric-sub num ${fairUp ? 'is-up' : 'is-down'}`}>
              {fmtSigned(fairDeltaCents, 1)}¢ к mid
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">ДРИФТ</span>
            <span className={`metric-value num ${bot.driftBps > 0.02 ? 'is-up' : bot.driftBps < -0.02 ? 'is-down' : ''}`}>
              {fmtSigned(bot.driftBps)}
            </span>
            <span className="metric-sub">bps / тик</span>
          </div>
          <div className="metric">
            <span className="metric-label">ВОЛАТ.</span>
            <span className="metric-value num">{bot.sigmaBps.toFixed(2)}</span>
            <span className="metric-sub">bps / тик</span>
          </div>
          <div className="metric">
            <span className="metric-label">КОНФ.</span>
            <span className="metric-value num">{Math.round(bot.confidence * 100)}%</span>
            <span className="metric-sub">{regimeWord[bot.detectedRegime]}</span>
          </div>
        </div>

        <div className="inventory">
          <div className="inventory-head">
            <span className="stat-label">ИНВЕНТАРЬ</span>
            <span className={`inv-value num ${invClass}`}>
              {bot.inventory > 0 ? '+' : ''}
              {bot.inventory}
              <i> контрактов</i>
            </span>
            <span className="inv-limit">лимит ±{bot.maxInventory}</span>
          </div>
          <div
            className="inv-gauge"
            role="img"
            aria-label={`Инвентарь ${bot.inventory} контрактов при мягком лимите ${bot.maxInventory}`}
          >
            <div className="inv-track">
              <span className="inv-limit-tick inv-limit-tick--left" />
              <span className="inv-limit-tick inv-limit-tick--right" />
              <span className="inv-zero" />
              {invWidth > 0 && (
                <span
                  className={`inv-fill inv-fill--${invClass}`}
                  style={{ left: `${invLeft}%`, width: `${invWidth}%` }}
                />
              )}
              <span className={`inv-marker inv-marker--${invClass}`} style={{ left: `${invPosition}%` }} />
            </div>
            <div className="inv-scale num">
              <span>−{GAUGE_RANGE}</span>
              <span>0</span>
              <span>+{GAUGE_RANGE}</span>
            </div>
          </div>
        </div>

        <div className="thesis">
          <div className="thesis-head">
            <span className="thesis-prompt">&gt;_</span>
            <span className="thesis-label">ТЕЗИС</span>
            <span className={`action-chip action-chip--${actionClass}`}>{actionLabel[action](bot.actionQty)}</span>
            <span className="thesis-signal">
              сигнал <b className={`num ${signalClass}`}>{fmtSigned(bot.signal)}</b>
            </span>
          </div>
          <p className="thesis-text">{bot.thesis}</p>
        </div>
      </div>
    </section>
  );
}

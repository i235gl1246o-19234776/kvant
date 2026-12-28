import type { EngineState } from '../engine/types';
import { fmtInt } from '../lib/format';

interface FooterProps {
  state: EngineState;
  running: boolean;
}

export function Footer({ state, running }: FooterProps) {
  const latest = state.log[0]?.text ?? 'Ожидание событий…';
  const tick = String(state.sessionTick).padStart(5, '0');

  return (
    <footer className="statusbar" aria-label="Статус симуляции">
      <div className="status-left">
        <span className={`status-item status-engine ${running ? 'is-live' : 'is-paused'}`}>
          <i className="status-dot" />
          {running ? 'ДВИЖОК ОНЛАЙН' : 'ПАУЗА'}
        </span>
        <span className="status-item">
          ТИК <b className="num">{tick}</b>
        </span>
        <span className="status-item status-seed">
          SEED <b className="num">{state.seedHex}</b>
        </span>
        <span className="status-item status-orders">
          ЗАЯВОК <b className="num">{fmtInt(state.bookOrders)}</b>
        </span>
        <span className="status-item status-disclaimer">СИМУЛЯЦИЯ · НЕ ИНВЕСТИЦИОННАЯ РЕКОМЕНДАЦИЯ</span>
      </div>

      <div className="status-ticker" title={latest}>
        <span className="ticker-caret">›</span>
        <span className="ticker-text">{latest}</span>
      </div>

      <div className="status-hints" aria-hidden="true">
        <span>
          <kbd>ПРОБЕЛ</kbd> пауза
        </span>
        <span>
          <kbd>1–4</kbd> скорость
        </span>
        <span>
          <kbd>R</kbd> сброс
        </span>
        <span>
          <kbd>M</kbd> модель
        </span>
      </div>
    </footer>
  );
}

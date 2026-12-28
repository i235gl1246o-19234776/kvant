import { SPEEDS, type Speed } from '../engine/constants';
import type { EngineState } from '../engine/types';
import { PauseIcon, PlayIcon, ResetIcon, ShockIcon } from './Icons';

interface HeaderProps {
  state: EngineState;
  running: boolean;
  speed: Speed;
  onToggleRunning: () => void;
  onSpeed: (speed: Speed) => void;
  onShock: (direction: 1 | -1) => void;
  onReset: () => void;
  onOpenModel: () => void;
  onOpenTerminal: () => void;
}

export function Header({
  state,
  running,
  speed,
  onToggleRunning,
  onSpeed,
  onShock,
  onReset,
  onOpenModel,
  onOpenTerminal,
}: HeaderProps) {
  const cooling = state.shockCooldown > 0;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="brand" onClick={onOpenTerminal} aria-label="KVANT — терминал">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="26" height="26">
              <rect width="32" height="32" rx="8" fill="currentColor" />
              <path
                d="M10 8v16M10 16l9.5-8M10 16l9.5 8"
                stroke="#06110d"
                strokeWidth="3.2"
                strokeLinecap="square"
                fill="none"
              />
            </svg>
          </span>
          <span className="brand-copy">
            <span className="brand-name">KVANT</span>
            <span className="brand-sub">STOCHASTIC MARKET LAB</span>
          </span>
        </button>

        <nav className="topnav" aria-label="Разделы">
          <button type="button" className="topnav-item is-active" onClick={onOpenTerminal}>
            Терминал
          </button>
          <button type="button" className="topnav-item" onClick={onOpenModel}>
            Модель
          </button>
        </nav>
      </div>

      <div className="topbar-title" aria-hidden="true">
        <span className="traffic-lights">
          <i />
          <i />
          <i />
        </span>
        <span className="topbar-file">matching_engine.ts</span>
        <span className="topbar-dash">—</span>
        <span className="topbar-file muted">market_maker_bot</span>
      </div>

      <div className="topbar-controls">
        <button
          type="button"
          className={`control-btn control-btn--primary${running ? '' : ' is-paused'}`}
          onClick={onToggleRunning}
          title={running ? 'Пауза (Пробел)' : 'Продолжить (Пробел)'}
          aria-pressed={!running}
        >
          {running ? <PauseIcon /> : <PlayIcon />}
          <span>{running ? 'ПАУЗА' : 'ПУСК'}</span>
        </button>

        <div className="segmented" role="group" aria-label="Скорость симуляции">
          {SPEEDS.map((value, index) => (
            <button
              key={value}
              type="button"
              className={`segmented-btn${speed === value ? ' is-active' : ''}`}
              onClick={() => onSpeed(value)}
              aria-pressed={speed === value}
              title={`Скорость ${value}× (клавиша ${index + 1})`}
            >
              {value}×
            </button>
          ))}
        </div>

        <div className="shock-group" role="group" aria-label="Внешний шок">
          <button
            type="button"
            className="shock-btn shock-btn--up"
            onClick={() => onShock(1)}
            disabled={cooling}
            title={cooling ? 'Шок перезаряжается' : 'Шок вверх: агрессивная покупка и тренд вверх'}
            aria-label="Шок вверх — агрессивная покупка"
          >
            <ShockIcon up />
            <span>ШОК</span>
          </button>
          <button
            type="button"
            className="shock-btn shock-btn--down"
            onClick={() => onShock(-1)}
            disabled={cooling}
            title={cooling ? 'Шок перезаряжается' : 'Шок вниз: агрессивная продажа и тренд вниз'}
            aria-label="Шок вниз — агрессивная продажа"
          >
            <ShockIcon up={false} />
            <span>ШОК</span>
          </button>
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onReset}
          title="Перезапустить сессию (R)"
          aria-label="Сбросить симуляцию"
        >
          <ResetIcon />
        </button>
      </div>
    </header>
  );
}

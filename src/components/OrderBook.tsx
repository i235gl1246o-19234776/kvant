import type { BookLevel, EngineState } from '../engine/types';
import { clamp, fmt2, fmtSignedPct } from '../lib/format';

interface OrderBookProps {
  state: EngineState;
}

interface RowProps {
  level: BookLevel;
  side: 'bid' | 'ask';
  maxQty: number;
}

function BookRow({ level, side, maxQty }: RowProps) {
  const depth = clamp(level.qty / Math.max(1, maxQty), 0, 1) * 100;
  return (
    <div
      className={`ob-row ob-row--${side}${level.hasBot ? ' has-bot' : ''}`}
      title={`${fmt2(level.price)} · ${level.qty} контр. · заявок: ${level.orders}${level.hasBot ? ' · есть заявка бота' : ''}`}
    >
      <span
        className="ob-depth"
        style={{ width: `${Math.max(3, depth)}%` }}
        aria-hidden="true"
      />
      <span className="ob-price num">{fmt2(level.price)}</span>
      <span className="ob-qty num">{level.qty}</span>
      <span className="ob-flag">{level.hasBot ? <span className="bot-tag">БОТ</span> : null}</span>
    </div>
  );
}

export function OrderBook({ state }: OrderBookProps) {
  const asks = state.asks.slice(0, 7);
  const bids = state.bids.slice(0, 7);
  const maxQty = Math.max(1, ...asks.map((l) => l.qty), ...bids.map((l) => l.qty));
  const imbalancePct = state.bookImbalance * 100;
  const imbalanceClass = imbalancePct > 1 ? 'is-up' : imbalancePct < -1 ? 'is-down' : 'is-flat';
  const spread = state.spreadTicks * 0.01;

  // Highest ask at the top, best ask just above the spread; best bid just below it.
  const asksDescending = [...asks].reverse();

  return (
    <section className="panel panel--book" aria-label="Стакан заявок">
      <div className="panel-head">
        <div className="panel-head-left">
          <h2 className="panel-title">СТАКАН ЗАЯВОК</h2>
          <span className="tag">7 УРОВНЕЙ</span>
        </div>
        <div className="book-legend">
          <span className="bot-tag">БОТ</span>
          <span className="head-note">заявки агента</span>
        </div>
      </div>

      <div className="ob-body">
        <div className="ob-side ob-side--asks" aria-label="Заявки на продажу">
          {asksDescending.length === 0 && <div className="ob-empty">нет асков</div>}
          {asksDescending.map((level) => (
            <BookRow key={`ask-${level.price}`} level={level} side="ask" maxQty={maxQty} />
          ))}
        </div>

        <div className="ob-spread">
          <span className="ob-spread__item">
            <i>СПРЕД</i> <b className="num">{spread.toFixed(2)}</b>
          </span>
          <span className="ob-spread__item ob-spread__mid">
            <i>MID</i> <b className="num">{fmt2(state.mid)}</b>
          </span>
          <span className={`ob-spread__item ob-spread__imb ${imbalanceClass}`}>
            <i>ПЕРЕВЕС</i> <b className="num">{fmtSignedPct(imbalancePct, 0)}</b>
          </span>
        </div>

        <div className="ob-side ob-side--bids" aria-label="Заявки на покупку">
          {bids.length === 0 && <div className="ob-empty">нет бидов</div>}
          {bids.map((level) => (
            <BookRow key={`bid-${level.price}`} level={level} side="bid" maxQty={maxQty} />
          ))}
        </div>
      </div>
    </section>
  );
}

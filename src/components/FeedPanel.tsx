import { useState } from 'react';
import type { EngineState, LogKind } from '../engine/types';
import { fmt2, fmtTime } from '../lib/format';

interface FeedPanelProps {
  state: EngineState;
}

type FeedTab = 'tape' | 'log';

const logBadge: Record<LogKind, string> = {
  system: 'СИСТ',
  shock: 'ШОК',
  regime: 'HMM',
  trade: 'ИИ',
  fill: 'FILL',
};

export function FeedPanel({ state }: FeedPanelProps) {
  const [tab, setTab] = useState<FeedTab>('tape');
  const tape = state.tape;
  const log = state.log;

  return (
    <section className="panel panel--feed" aria-label="Лента сделок и журнал событий">
      <div className="panel-head feed-head">
        <div className="feed-tabs" role="tablist" aria-label="Лента или журнал">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tape'}
            className={`feed-tab${tab === 'tape' ? ' is-active' : ''}`}
            onClick={() => setTab('tape')}
          >
            ЛЕНТА <span>{tape.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'log'}
            className={`feed-tab${tab === 'log' ? ' is-active' : ''}`}
            onClick={() => setTab('log')}
          >
            ЛОГ <span>{log.length}</span>
          </button>
        </div>
        <span className="head-note feed-note">новые сверху</span>
      </div>

      <div className="feed-body" role="tabpanel">
        {tab === 'tape' && (
          <>
            {tape.length === 0 && <div className="feed-empty">Ожидание первых сделок…</div>}
            {tape.map((trade) => {
              const isBuy = trade.side === 'buy';
              return (
                <div
                  key={trade.id}
                  className={`feed-row tape-row${trade.bot ? ' is-bot' : ''}`}
                  title={`${fmtTime(trade.timeSec)} · ${isBuy ? 'покупка' : 'продажа'} по рынку · ${fmt2(trade.price)} × ${trade.qty}${
                    trade.bot ? ` · бот (${trade.botRole === 'maker' ? 'maker' : 'taker'})` : ''
                  }`}
                >
                  <span className="feed-time num">{fmtTime(trade.timeSec)}</span>
                  <span className={`feed-price num ${isBuy ? 'is-up' : 'is-down'}`}>{fmt2(trade.price)}</span>
                  <span className="feed-qty num">{trade.qty}</span>
                  <span className={`feed-side ${isBuy ? 'is-up' : 'is-down'}`}>{isBuy ? '▲' : '▼'}</span>
                  <span className="feed-flag">
                    {trade.bot ? (
                      <span className="bot-tag">
                        БОТ <i>{trade.botRole === 'maker' ? 'm' : 't'}</i>
                      </span>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </>
        )}

        {tab === 'log' && (
          <>
            {log.length === 0 && <div className="feed-empty">Журнал пуст</div>}
            {log.map((event) => (
              <div
                key={event.id}
                className={`feed-row log-row log-row--${event.kind}`}
                title={`${fmtTime(event.timeSec)} · ${event.text}`}
              >
                <span className="feed-time num">{fmtTime(event.timeSec)}</span>
                <span className={`log-badge log-badge--${event.kind}`}>{logBadge[event.kind]}</span>
                <span className="log-text">{event.text}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

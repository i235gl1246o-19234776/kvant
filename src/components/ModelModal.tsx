import { useEffect, useRef } from 'react';
import { AGENT_PARAMS, HMM_MEANS, HMM_SIGMAS } from '../engine/engine';
import type { EngineState, Regime } from '../engine/types';
import { fmt2, fmtSigned, fmtSignedPct } from '../lib/format';
import { CloseIcon } from './Icons';

interface ModelModalProps {
  open: boolean;
  onClose: () => void;
  state: EngineState;
}

const regimeLabel: Record<Regime, string> = {
  range: 'ФЛЭТ',
  trend: 'ТРЕНД',
  volatile: 'ХАОС',
};

const pct = (value: number): string => `${Math.round(value * 100)}%`;

export function ModelModal({ open, onClose, state }: ModelModalProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const bot = state.bot;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => closeRef.current?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(timer);
    };
  }, [open, onClose]);

  if (!open) return null;

  const pTrend = bot.probs.trendUp + bot.probs.trendDown;
  const sigmaDollars = (state.mid * bot.sigmaBps) / 10_000;

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="model-title">
        <div className="modal-head">
          <div>
            <span className="eyebrow">МОДЕЛЬ · KVANT / 01</span>
            <h2 id="model-title">Как устроен стохастический рынок и ИИ-агент</h2>
            <p className="modal-lead">
              Рынок живёт по режимно-переключаемому процессу в лог-цене. Агент не видит скрытый режим — он
              оценивает его по общедоступным доходностям и торгует через настоящий лимитный стакан с
              приоритетом цены и времени.
            </p>
          </div>
          <button ref={closeRef} type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Закрыть">
            <CloseIcon />
          </button>
        </div>

        <div className="modal-scroll">
          <div className="model-live" aria-label="Скрытое состояние рынка и оценка агента">
            <div className="model-live__cell" title="Скрытое состояние рынка: агент его не видит и оценивает по доходностям">
              <span className="stat-label">СКРЫТЫЙ РЕЖИМ</span>
              <b className={`model-live__value ${state.latentRegime === 'trend' ? 'is-violet' : state.latentRegime === 'volatile' ? 'is-amber' : 'is-blue'}`}>
                {regimeLabel[state.latentRegime]}
                {state.latentRegime === 'trend' ? (state.latentTrendDir > 0 ? ' ↑' : ' ↓') : ''}
              </b>
              <span className="stat-sub">F = {fmt2(state.latentFairValue)}</span>
            </div>
            <div className="model-live__cell">
              <span className="stat-label">МНЕНИЕ HMM</span>
              <b className="model-live__value">
                {regimeLabel[bot.detectedRegime]} {pct(bot.regimeStrength)}
              </b>
              <span className="stat-sub">
                флэт {pct(bot.probs.range)} · тренд {pct(pTrend)} · хаос {pct(bot.probs.volatile)}
              </span>
            </div>
            <div className="model-live__cell">
              <span className="stat-label">FAIR АГЕНТА</span>
              <b className="model-live__value num">{fmt2(bot.fair)}</b>
              <span className="stat-sub" title={`mid ${fmt2(state.mid)} · дрифт ${fmtSigned(bot.driftBps)} bps/тик`}>
                mid {fmt2(state.mid)} · {fmtSigned(bot.driftBps)} bps
              </span>
            </div>
            <div className="model-live__cell">
              <span className="stat-label">СЧЁТ АГЕНТА</span>
              <b className={`model-live__value num ${bot.pnl >= 0 ? 'is-up' : 'is-down'}`}>
                {bot.pnl >= 0 ? '+' : '−'}${Math.abs(bot.pnl).toFixed(2)}
              </b>
              <span className="stat-sub">инвентарь {bot.inventory > 0 ? '+' : ''}{bot.inventory} · {fmtSignedPct(bot.pnlPct)}</span>
            </div>
          </div>

          <div className="model-grid">
            <article className="model-card">
              <span className="eyebrow">01 · ЦЕНООБРАЗОВАНИЕ</span>
              <h3>Режимно-переключаемая jump-diffusion</h3>
              <p>
                Скрытая справедливая цена <i>F<sub>t</sub></i> живёт в лог-пространстве{' '}
                <i>x<sub>t</sub> = ln F<sub>t</sub></i>. Режим <i>r<sub>t</sub></i> ∈ {'{'}флэт, тренд, хаос{'}'}{' '}
                меняется по цепи Маркова с липкостью 0.92–0.97, а медленный якорь <i>a<sub>t</sub></i> тянет цену
                во флэте и хаосе.
              </p>
              <div className="formula">
                x<sub>t+1</sub> = x<sub>t</sub> + κ<sub>r</sub>(a<sub>t</sub> − x<sub>t</sub>)
                + 𝟙<sub>{'{r=T}'}</sub> · d<sub>t</sub> · μ<sub>T</sub> + σ<sub>r</sub> ε<sub>t</sub> + J<sub>t</sub>
                <br />
                a<sub>t+1</sub> = a<sub>t</sub> + 0.006 (x<sub>t+1</sub> − a<sub>t</sub>),&nbsp;&nbsp; ε<sub>t</sub> ~ N(0, 1)
              </div>
              <div className="table-wrap">
                <table className="model-table">
                  <thead>
                    <tr>
                      <th>режим</th>
                      <th>μ / тик</th>
                      <th>σ / тик</th>
                      <th>κ</th>
                      <th>P(jump)</th>
                      <th>λ заявок</th>
                      <th>спред</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><i className="dot dot--blue" /> флэт</td>
                      <td>0</td>
                      <td>2.0 bps</td>
                      <td>0.035</td>
                      <td>0.0005</td>
                      <td>1.25</td>
                      <td>2¢</td>
                    </tr>
                    <tr>
                      <td><i className="dot dot--violet" /> тренд</td>
                      <td>+1.8 bps</td>
                      <td>2.6 bps</td>
                      <td>0</td>
                      <td>0.0008</td>
                      <td>1.85</td>
                      <td>2¢</td>
                    </tr>
                    <tr>
                      <td><i className="dot dot--amber" /> хаос</td>
                      <td>0</td>
                      <td>7.8 bps</td>
                      <td>0.012</td>
                      <td>0.020</td>
                      <td>2.60</td>
                      <td>4¢</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="model-note">
                1 bps = 0.01% от цены, шаг сетки Δ = $0.01, одна свеча = 12 тиков = 60 секунд симуляции. Шок
                из панели управления принудительно включает тренд, сдвигает <i>x</i> на 35–55 bps и отправляет
                в стакан крупную агрессивную заявку.
              </p>
            </article>

            <article className="model-card">
              <span className="eyebrow">02 · СТАКАН И СДЕЛКИ</span>
              <h3>Price-time priority без подглядывания</h3>
              <p>
                Каждый тик фоновые маркет-мейкеры переставляют 12 уровней вокруг{' '}
                <i>round(F<sub>t</sub>/Δ)</i>; объём уровней распределён логнормально и растёт с глубиной. Бот
                добавляет в тот же стакан одну заявку на покупку и/или продажу. Пришедшая заявка исполняется по
                лучшей цене, а внутри уровня — по времени постановки.
              </p>
              <div className="formula">
                N<sub>t</sub> = 1 + Poisson(λ<sub>r</sub>),&nbsp;&nbsp; q<sub>i</sub> ≈ LogN(0.55, 0.5²)
                <br />
                P(buy) = ½ + ½ · [ b<sub>r</sub>(x<sub>t</sub>, a<sub>t</sub>, d<sub>t</sub>) + 0.22 · s<sub>t</sub> ]
              </div>
              <ul className="model-list">
                <li>
                  <b>Поток шума.</b> Направление заявок смещено в сторону режима: в тренде — по его направлению{' '}
                  <i>dir<sub>t</sub></i>, во флэте — к якорю <i>a<sub>t</sub></i>, в хаосе — по последнему импульсу.
                  Настроение <i>s<sub>t</sub></i> — OU-процесс.
                </li>
                <li>
                  <b>Киты.</b> С вероятностью 5% к размеру заявки добавляется 5–15 контрактов; шоковый принт — 28–45.
                </li>
                <li>
                  <b>Исполнение.</b> Сделка печатается по цене стоящей заявки. Если исполнена заявка бота — в ленте
                  появляется метка <span className="bot-tag">БОТ</span>: <i>m</i> — maker, <i>t</i> — taker.
                </li>
                <li>
                  <b>Свечи.</b> OHLC и объём собираются из реальных принтов; незакрытая свеча обновляется на каждом тике.
                </li>
              </ul>
            </article>

            <article className="model-card">
              <span className="eyebrow">03 · МОЗГ АГЕНТА</span>
              <h3>Байесовский HMM + стохастический осциллятор</h3>
              <p>
                Агент наблюдает только <i>mid</i> стакана и доходность <i>r<sub>t</sub> = ln(mid<sub>t</sub>/mid<sub>t−1</sub>)</i>.
                Его скрытые состояния — 4: флэт, тренд ↑, тренд ↓, хаос. Фильтр предсказывает вероятности через
                матрицу перехода и обновляет их по гауссовской правдоподобности.
              </p>
              <div className="formula">
                p<sup>−</sup><sub>t,j</sub> = Σ<sub>i</sub> p<sub>t−1,i</sub> T<sub>ij</sub><br />
                p<sub>t,j</sub> ∝ p<sup>−</sup><sub>t,j</sub> · N(r<sub>t</sub>; m<sub>j</sub>, s<sub>j</sub>²)
                &nbsp;&nbsp;→&nbsp;&nbsp; μ̂<sub>t</sub> = Σ p<sub>t,j</sub> m<sub>j</sub>,&nbsp;&nbsp;
                σ̂<sub>t</sub>² = Σ p<sub>t,j</sub> [s<sub>j</sub>² + (m<sub>j</sub> − μ̂<sub>t</sub>)²]
              </div>
              <p>
                Средние состояний <i>m</i> = [{HMM_MEANS.map((v) => v.toFixed(5)).join('; ')}], сигмы{' '}
                <i>s</i> = [{HMM_SIGMAS.map((v) => v.toFixed(5)).join('; ')}]. Стохастический осциллятор Лейна
                считается по 14 свечам с тройным сглаживанием:
              </p>
              <div className="formula">
                %K<sub>t</sub> = 100 · (C<sub>t</sub> − LL<sub>14</sub>) / (HH<sub>14</sub> − LL<sub>14</sub>),&nbsp;&nbsp;
                %K<sup>slow</sup> = SMA<sub>3</sub>(%K),&nbsp;&nbsp; %D = SMA<sub>3</sub>(%K<sup>slow</sup>)
              </div>
              <p>
                Осциллятор читается условно по режиму: во флэте агент фейдит экстремумы (%K ≤ 25 — перепродан,
                ≥ 75 — перекуплен), в тренде — покупает откаты вверх и продаёт отскоки вниз. Итоговый сигнал:
              </p>
              <div className="formula">
                d<sub>t</sub> = p<sub>↑</sub> − p<sub>↓</sub>,&nbsp;&nbsp; u<sub>t</sub> = (50 − %K<sub>t</sub>)/50
                <br />
                S<sub>t</sub> = d<sub>t</sub>(1 + 0.35 d<sub>t</sub>u<sub>t</sub>) + 0.95 p<sub>R</sub>u<sub>t</sub> + 0.12 OFI<sub>t</sub>
              </div>
              <p className="model-note">
                <i>OFI<sub>t</sub></i> — дисбаланс суммарного объёма первых пяти фоновых заявок с каждой стороны
                стакана. Если <i>S<sub>t</sub></i> ≥ {AGENT_PARAMS.entryThreshold} + {AGENT_PARAMS.volThreshold}·p
                <sub>V</sub> (и не прошло cooldown 6 тиков), агент берёт ликвидность по рынку объёмом 1–3 контракта.
                При {'|'}S<sub>t</sub>{'|'} &gt; 0.22 он оставляет котировку только в сторону сигнала — не продаёт в
                сильный рост и не покупает в падение.
              </p>
            </article>

            <article className="model-card">
              <span className="eyebrow">04 · КОТИРОВКИ И РИСК</span>
              <h3>Avellaneda–Stoikov с поправкой на сигнал</h3>
              <p>
                В нейтральном режиме агент выставляет двусторонние лимитные котировки вокруг справедливой цены.
                Резервационная цена сдвигается против накопленного инвентаря <i>q<sub>t</sub></i>, а полуспред
                растёт с волатильностью. Дополнительный буфер в 1 тик компенсирует позицию в очереди и риск
                устаревшей котировки.
              </p>
              <div className="formula">
                F̂<sub>t</sub> = mid<sub>t</sub> · exp(2 μ̂<sub>t</sub>),&nbsp;&nbsp; σ̃<sub>t</sub> = mid<sub>t</sub> · σ̂<sub>t</sub><br />
                δ<sub>t</sub> = ½ γ σ̃<sub>t</sub>² τ + (1/γ) ln(1 + γ/κ)<br />
                r<sub>t</sub><sup>ticks</sup> = F̂<sub>t</sub>/Δ − clamp(q<sub>t</sub> γ σ̃<sub>t</sub>² τ / Δ, −5, 5)<br />
                h<sub>t</sub> = clamp(round(δ<sub>t</sub>/Δ) + 1, 2, 7)<br />
                bid<sub>t</sub> = round(r<sub>t</sub><sup>ticks</sup>) − h<sub>t</sub>,&nbsp;&nbsp;
                ask<sub>t</sub> = round(r<sub>t</sub><sup>ticks</sup>) + h<sub>t</sub>
              </div>
              <ul className="model-list">
                <li>
                  <b>Параметры:</b> γ = {AGENT_PARAMS.gamma}, κ = {AGENT_PARAMS.kappa} $⁻¹, τ ={' '}
                  {AGENT_PARAMS.horizonTicks} тиков; полуспред ограничен 2–7 тиками, сдвиг инвентаря — ±5 тиков.
                </li>
                <li>
                  <b>Размер котировки:</b> 3 контракта (2 — при повышенной волатильности). На стороне набора риска:
                  1 контракт при |q| ≥ 5 и 0 при |q| ≥ 9. Мягкий лимит — ±{bot.maxInventory} контрактов.
                </li>
                <li>
                  <b>Котировки не пересекают стакан:</b> bid ≤ best ask − 1 тик, ask ≥ best bid + 1 тик, поэтому
                  лимитные заявки всегда работают как maker.
                </li>
                <li>
                  <b>Учёт:</b> P&amp;L = cash + q·mid − $10 000; комиссии в симуляции равны нулю. Реализованная и
                  нереализованная части пересчитываются от средней цены входа.
                </li>
              </ul>
              <p className="model-note">
                Текущая оценка σ̃ в долларах: ${sigmaDollars.toFixed(4)} — это <i>mid · σ̂</i>, где σ̂ ={' '}
                {bot.sigmaBps.toFixed(2)} bps/тик. Резервационная цена и полуспред считаются в долларах, затем
                переводятся в тики; <i>+1</i> к полуспреду — буфер за очередь и устаревание котировки.
              </p>
            </article>
          </div>

          <div className="model-card model-card--wide">
            <span className="eyebrow">05 · ОДИН ТИК ВНУТРИ ДВИЖКА</span>
            <ol className="model-steps">
              <li>
                <b>Режим и цена.</b> Цепь Маркова при необходимости меняет режим; <i>x<sub>t</sub></i> получает
                притяжение к якорю, дрейф, диффузию и возможный скачок.
              </li>
              <li>
                <b>Фон стакана.</b> Фоновые заявки снимаются и переставляются вокруг нового <i>F<sub>t</sub></i>;
                заявки бота остаются на месте до его решения.
              </li>
              <li>
                <b>Фильтр.</b> HMM обновляет вероятности режимов по доходности <i>mid</i>; считаются μ̂, σ̂ и F̂.
              </li>
              <li>
                <b>Решение бота</b> (каждые 2 тика). Снимаются старые котировки, считается сигнал; при высоком
                сигнале — taker-заявка, затем новые лимитные котировки; фон переставляется вокруг них.
              </li>
              <li>
                <b>Поток шума.</b> Poisson(λ) рыночных заявок исполняются по price-time priority, печатаются сделки,
                обновляются свеча и лента.
              </li>
              <li>
                <b>Учёт.</b> Если стакан односторонний, фон возвращает ликвидность; пересчитываются P&amp;L, просадка
                и точка кривой доходности.
              </li>
            </ol>
          </div>

          <p className="model-disclaimer">
            KVANT — учебная песочница. Цены, стакан, сделки и доходность генерируются стохастической моделью и не
            являются рыночными данными или инвестиционной рекомендацией. Полное математическое описание и инструкция
            запуска — в README репозитория.
          </p>
        </div>

        <div className="modal-foot">
          <span className="modal-foot__note">Закрыть: Esc</span>
          <button type="button" className="control-btn control-btn--primary" onClick={onClose}>
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
}

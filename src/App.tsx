import { useCallback, useEffect, useState } from 'react';
import { AgentPanel } from './components/AgentPanel';
import { EquityChart } from './components/EquityChart';
import { FeedPanel } from './components/FeedPanel';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { ModelModal } from './components/ModelModal';
import { OrderBook } from './components/OrderBook';
import { PriceChart } from './components/PriceChart';
import { StochasticChart } from './components/StochasticChart';
import { SPEEDS, type Speed } from './engine/constants';
import { useEngine } from './hooks/useEngine';

export default function App() {
  const { state, running, speed, toggleRunning, setSpeed, reset, shock } = useEngine();
  const [modelOpen, setModelOpen] = useState(false);

  const openModel = useCallback(() => setModelOpen(true), []);
  const closeModel = useCallback(() => setModelOpen(false), []);
  const openTerminal = useCallback(() => {
    setModelOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (modelOpen) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        toggleRunning();
        return;
      }

      const digit = Number.parseInt(event.key, 10);
      if (digit >= 1 && digit <= SPEEDS.length) {
        event.preventDefault();
        setSpeed(SPEEDS[digit - 1] as Speed);
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'r' || key === 'к') {
        event.preventDefault();
        reset();
      } else if (key === 'm' || key === 'ь') {
        event.preventDefault();
        openModel();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modelOpen, toggleRunning, setSpeed, reset, openModel]);

  return (
    <div className="app" data-running={running}>
      <div className="backdrop" aria-hidden="true" />
      <Header
        state={state}
        running={running}
        speed={speed}
        onToggleRunning={toggleRunning}
        onSpeed={setSpeed}
        onShock={shock}
        onReset={reset}
        onOpenModel={openModel}
        onOpenTerminal={openTerminal}
      />

      <main className="workspace">
        <section className="col-main" aria-label="Рынок">
          <PriceChart state={state} />
          <div className="analytics-row">
            <EquityChart state={state} />
            <StochasticChart state={state} />
          </div>
        </section>

        <aside className="col-side" aria-label="Агент и стакан">
          <OrderBook state={state} />
          <AgentPanel state={state} running={running} />
          <FeedPanel state={state} />
        </aside>
      </main>

      <Footer state={state} running={running} />
      <ModelModal open={modelOpen} onClose={closeModel} state={state} />
    </div>
  );
}

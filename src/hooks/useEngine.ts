import { useCallback, useEffect, useRef, useState } from 'react';
import { MarketEngine } from '../engine/engine';
import { BASE_TICK_MS, SPEEDS, type Speed } from '../engine/constants';
import { hashSeed } from '../engine/rng';
import type { EngineState } from '../engine/types';

export const DEFAULT_SEED = 0x4b56414e; // "KVAN" in ASCII

function readSeedFromUrl(): number {
  try {
    const raw = new URLSearchParams(window.location.search).get('seed');
    if (!raw) return DEFAULT_SEED;
    if (/^\d+$/.test(raw)) return Number(raw) >>> 0;
    if (/^0x[0-9a-f]+$/i.test(raw)) return Number.parseInt(raw, 16) >>> 0;
    return hashSeed(raw);
  } catch {
    return DEFAULT_SEED;
  }
}

export interface EngineController {
  state: EngineState;
  running: boolean;
  speed: Speed;
  toggleRunning: () => void;
  setSpeed: (speed: Speed) => void;
  reset: () => void;
  shock: (direction: 1 | -1) => void;
}

export function useEngine(): EngineController {
  const seedRef = useRef<number | null>(null);
  if (seedRef.current === null) seedRef.current = readSeedFromUrl();

  const engineRef = useRef<MarketEngine | null>(null);
  if (engineRef.current === null) engineRef.current = new MarketEngine(seedRef.current);

  const [state, setState] = useState<EngineState>(() => engineRef.current!.getState());
  const [running, setRunning] = useState(true);
  const [speed, setSpeedState] = useState<Speed>(1);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(
      () => {
        const engine = engineRef.current;
        if (!engine) return;
        engine.step();
        setState(engine.getState());
      },
      Math.max(35, BASE_TICK_MS / speed),
    );
    return () => window.clearInterval(interval);
  }, [running, speed]);

  const toggleRunning = useCallback(() => setRunning((value) => !value), []);

  const setSpeed = useCallback((next: Speed) => {
    if ((SPEEDS as readonly number[]).includes(next)) setSpeedState(next);
  }, []);

  const reset = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.reset(seedRef.current ?? DEFAULT_SEED);
    setState(engine.getState());
  }, []);

  const shock = useCallback((direction: 1 | -1) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.injectShock(direction);
    setState(engine.getState());
  }, []);

  return { state, running, speed, toggleRunning, setSpeed, reset, shock };
}

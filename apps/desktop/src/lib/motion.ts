import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
  precision?: number;
}

export const SPRING_SNAPPY: SpringConfig = {
  stiffness: 440,
  damping: 32,
  mass: 1,
  precision: 0.01,
};

export const SPRING_FLUID: SpringConfig = {
  stiffness: 320,
  damping: 28,
  mass: 1,
  precision: 0.01,
};

export const SPRING_TACTILE: SpringConfig = {
  stiffness: 520,
  damping: 30,
  mass: 0.9,
  precision: 0.01,
};

export const SPRING_GENTLE: SpringConfig = {
  stiffness: 200,
  damping: 24,
  mass: 1.1,
  precision: 0.01,
};

export function stepSpring(
  current: number,
  target: number,
  velocity: number,
  config: SpringConfig,
  dt: number
): { value: number; velocity: number; settled: boolean } {
  const safeDt = Math.min(dt, 1 / 30);
  const precision = config.precision ?? 0.01;
  const force = -config.stiffness * (current - target);
  const damper = -config.damping * velocity;
  const accel = (force + damper) / config.mass;
  const nextVel = velocity + accel * safeDt;
  const nextVal = current + nextVel * safeDt;
  const settled = Math.abs(target - nextVal) < precision && Math.abs(nextVel) < precision;
  return settled
    ? { value: target, velocity: 0, settled: true }
    : { value: nextVal, velocity: nextVel, settled: false };
}

export function useSpringValue(target: number, config: SpringConfig = SPRING_FLUID): number {
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(target);
  const stateRef = useRef({ current: target, velocity: 0, target });

  useEffect(() => {
    stateRef.current.target = target;
    if (reduced) {
      stateRef.current.current = target;
      stateRef.current.velocity = 0;
      setValue(target);
      return;
    }

    let frame = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      const step = stepSpring(
        stateRef.current.current,
        stateRef.current.target,
        stateRef.current.velocity,
        config,
        dt || 1 / 60
      );
      stateRef.current.current = step.value;
      stateRef.current.velocity = step.velocity;
      setValue(step.value);
      if (!step.settled) {
        frame = window.requestAnimationFrame(tick);
      }
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target, config, reduced]);

  return reduced ? target : value;
}

export function useAnimatedPresence(
  open: boolean,
  exitMs = 150
): { mounted: boolean; stage: 'enter' | 'idle' | 'exit' } {
  const reduced = usePrefersReducedMotion();
  const [mounted, setMounted] = useState(open);
  const [stage, setStage] = useState<'enter' | 'idle' | 'exit'>(open ? 'idle' : 'exit');

  useEffect(() => {
    if (open) {
      setMounted(true);
      if (reduced) {
        setStage('idle');
        return;
      }
      setStage('enter');
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setStage('idle'));
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (!mounted) return;
    if (reduced) {
      setMounted(false);
      setStage('exit');
      return;
    }
    setStage('exit');
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.cancelAnimationFrame(timer) === undefined ? window.clearTimeout(timer) : undefined;
  }, [open, exitMs, mounted, reduced]);

  return { mounted, stage };
}

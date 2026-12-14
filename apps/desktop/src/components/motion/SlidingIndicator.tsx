import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';
import { SPRING_FLUID, stepSpring } from '../../lib/motion.js';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

interface SlidingIndicatorProps {
  containerRef: React.RefObject<HTMLElement | null>;
  activeKey: string | number;
  selector?: string;
  className?: string;
}

/**
 * Shared-element spring indicator that tracks the active child element inside
 * a container and glides via GPU-accelerated translate3d + dimensions.
 */
export const SlidingIndicator: React.FC<SlidingIndicatorProps> = ({
  containerRef,
  activeKey,
  selector = '[data-nx-active="true"]',
  className = 'nx-sliding-pill',
}) => {
  const reduced = usePrefersReducedMotion();
  const pillRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const animRef = useRef<{
    current: Rect;
    target: Rect;
    vel: { x: number; y: number; width: number; height: number };
    raf: number;
    initialized: boolean;
  }>({
    current: { x: 0, y: 0, width: 0, height: 0, visible: false },
    target: { x: 0, y: 0, width: 0, height: 0, visible: false },
    vel: { x: 0, y: 0, width: 0, height: 0 },
    raf: 0,
    initialized: false,
  });

  const applyRect = (rect: Rect) => {
    const el = pillRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
    el.style.width = `${rect.width}px`;
    el.style.height = `${rect.height}px`;
  };

  const measureAndAnimate = () => {
    const container = containerRef.current;
    if (!container) return;
    const targetEl = container.querySelector<HTMLElement>(selector);
    if (!targetEl) {
      setVisible(false);
      animRef.current.target.visible = false;
      return;
    }

    const cRect = container.getBoundingClientRect();
    const tRect = targetEl.getBoundingClientRect();
    const x = tRect.left - cRect.left + container.scrollLeft;
    const y = tRect.top - cRect.top + container.scrollTop;
    const width = tRect.width;
    const height = tRect.height;
    if (width === 0 || height === 0) return;

    const nextTarget: Rect = { x, y, width, height, visible: true };
    animRef.current.target = nextTarget;
    setVisible(true);

    if (reduced || !animRef.current.initialized) {
      animRef.current.current = nextTarget;
      animRef.current.vel = { x: 0, y: 0, width: 0, height: 0 };
      animRef.current.initialized = true;
      applyRect(nextTarget);
      return;
    }

    window.cancelAnimationFrame(animRef.current.raf);
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000 || 1 / 60, 1 / 30);
      last = now;
      const s = animRef.current;
      const sx = stepSpring(s.current.x, s.target.x, s.vel.x, SPRING_FLUID, dt);
      const sy = stepSpring(s.current.y, s.target.y, s.vel.y, SPRING_FLUID, dt);
      const sw = stepSpring(s.current.width, s.target.width, s.vel.width, SPRING_FLUID, dt);
      const sh = stepSpring(s.current.height, s.target.height, s.vel.height, SPRING_FLUID, dt);

      s.current = { x: sx.value, y: sy.value, width: sw.value, height: sh.value, visible: true };
      s.vel = { x: sx.velocity, y: sy.velocity, width: sw.velocity, height: sh.velocity };
      applyRect(s.current);

      if (!sx.settled || !sy.settled || !sw.settled || !sh.settled) {
        s.raf = window.requestAnimationFrame(tick);
      }
    };

    animRef.current.raf = window.requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    measureAndAnimate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, reduced]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      animRef.current.initialized = false;
      measureAndAnimate();
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(animRef.current.raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, selector]);

  return (
    <div
      ref={pillRef}
      aria-hidden="true"
      className={`absolute left-0 top-0 ${className}`}
      style={{
        opacity: visible ? 1 : 0,
        transition: 'opacity 140ms ease',
        willChange: 'transform, width, height',
      }}
    />
  );
};

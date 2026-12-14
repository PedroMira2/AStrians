import React, { useEffect, useRef } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';

interface StaggerGroupProps {
  children: React.ReactNode;
  className?: string;
  stepMs?: number;
}

export const StaggerGroup: React.FC<StaggerGroupProps> = ({
  children,
  className = '',
  stepMs = 36,
}) => {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const animatedOnceRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced || animatedOnceRef.current) return;
    if (typeof el.animate !== 'function') return;

    const run = () => {
      if (animatedOnceRef.current) return;
      animatedOnceRef.current = true;
      const items = Array.from(el.children) as HTMLElement[];
      items.forEach((child, idx) => {
        if (typeof child.animate !== 'function') return;
        const delay = Math.min(idx * stepMs, 220);
        child.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 10px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ],
          {
            duration: 340,
            delay,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          }
        );
      });
    };

    if (typeof IntersectionObserver === 'undefined') {
      run();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          run();
          observer.disconnect();
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [reduced, stepMs]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
};

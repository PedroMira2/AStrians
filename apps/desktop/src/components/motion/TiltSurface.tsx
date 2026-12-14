import React, { useRef } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';

interface TiltSurfaceProps {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  style?: React.CSSProperties;
}

/**
 * Tactile perspective & cursor-reactive specular spotlight wrapper.
 * Automatically inert when reduced motion is preferred or on touch pointers.
 */
export const TiltSurface: React.FC<TiltSurfaceProps> = ({
  children,
  className = '',
  maxTilt = 2.6,
  style,
}) => {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType === 'touch') return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - ny) * (maxTilt * 2);
    const ry = (nx - 0.5) * (maxTilt * 2);
    el.style.setProperty('--spot-x', `${(nx * 100).toFixed(1)}%`);
    el.style.setProperty('--spot-y', `${(ny * 100).toFixed(1)}%`);
    el.style.transform = `perspective(960px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-1.5px)`;
  };

  const handleLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = '';
  };

  return (
    <div
      ref={ref}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={`nx-card-interactive ${className}`}
      style={{
        transformStyle: 'preserve-3d',
        ...style,
      }}
    >
      {children}
    </div>
  );
};

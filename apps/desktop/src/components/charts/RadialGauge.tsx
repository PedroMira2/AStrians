import React from 'react';
import { SPRING_FLUID, useSpringValue } from '../../lib/motion.js';

type GaugeTone = 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'iris';

const TONE_VAR: Record<GaugeTone, string> = {
  accent: 'var(--nx-accent-fg)',
  success: 'var(--nx-success)',
  warning: 'var(--nx-warning)',
  danger: 'var(--nx-danger)',
  info: 'var(--nx-info)',
  iris: 'var(--nx-iris)',
};

interface RadialGaugeProps {
  value: number;
  max?: number;
  size?: number;
  strokeWidth?: number;
  tone?: GaugeTone;
  label: string;
  centerLabel?: React.ReactNode;
  arcDeg?: number;
}

/**
 * Precision 240-degree or 360-degree vector instrument arc with spring interpolation.
 */
export const RadialGauge: React.FC<RadialGaugeProps> = ({
  value,
  max = 100,
  size = 64,
  strokeWidth = 5.5,
  tone = 'accent',
  label,
  centerLabel,
  arcDeg = 240,
}) => {
  const safeMax = max > 0 ? max : 100;
  const targetRatio = Math.max(0, Math.min(1, value / safeMax));
  const animatedRatio = useSpringValue(targetRatio, SPRING_FLUID);

  const radius = (size - strokeWidth * 2) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = Math.max(0.1, Math.min(1, arcDeg / 360));
  const arcLength = circumference * arcFraction;
  const activeLength = arcLength * Math.max(0, Math.min(1, animatedRatio));
  const startRotate = 90 + (360 - arcDeg) / 2;
  const color = TONE_VAR[tone];

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label}: ${Math.round(targetRatio * 100)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="var(--nx-border-strong)"
          strokeOpacity={0.55}
          strokeWidth={strokeWidth}
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeLinecap="round"
          transform={`rotate(${startRotate} ${cx} ${cy})`}
        />
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${activeLength} ${circumference}`}
          strokeLinecap="round"
          transform={`rotate(${startRotate} ${cx} ${cy})`}
        />
      </svg>
      {centerLabel !== undefined && (
        <div className="absolute inset-0 flex items-center justify-center text-center pointer-events-none">
          {centerLabel}
        </div>
      )}
    </div>
  );
};

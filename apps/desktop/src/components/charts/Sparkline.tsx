import React from 'react';

interface SparklineProps {
  values: number[];
  label: string;
  max?: number;
  tone?: string;
  width?: number;
  height?: number;
}

export const Sparkline: React.FC<SparklineProps> = ({
  values,
  label,
  max = 100,
  tone = 'var(--nx-accent-fg)',
  width = 72,
  height = 20,
}) => {
  if (values.length < 2) {
    return <span className="block" style={{ width, height }} aria-hidden="true" />;
  }

  const safeMax = max > 0 ? max : 100;
  const stepX = width / (values.length - 1);
  const points = values.map((value, index) => {
    const clamped = Math.max(0, Math.min(safeMax, value));
    return `${(index * stepX).toFixed(2)},${(height - (clamped / safeMax) * height).toFixed(2)}`;
  });
  const line = points.join(' ');
  const area = `0,${height} ${line} ${width},${height}`;
  const last = values[values.length - 1] ?? 0;
  const min = Math.min(...values);
  const peak = Math.max(...values);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={`${label}: mínimo ${Math.round(min)}%, máximo ${Math.round(peak)}%, atual ${Math.round(last)}%`}
      className="shrink-0 overflow-visible"
    >
      <polygon points={area} fill={tone} opacity={0.12} />
      <polyline points={line} fill="none" stroke={tone} strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
};

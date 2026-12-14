import React, { useId } from 'react';

interface SparklineProps {
  values: number[];
  label: string;
  max?: number;
  tone?: string;
  width?: number;
  height?: number;
}

function buildSmoothSpline(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M${coords[0]!.x.toFixed(2)},${coords[0]!.y.toFixed(2)}`;
  let d = `M${coords[0]!.x.toFixed(2)},${coords[0]!.y.toFixed(2)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)]!;
    const p1 = coords[i]!;
    const p2 = coords[i + 1]!;
    const p3 = coords[Math.min(coords.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)}`;
  }
  return d;
}

export const Sparkline: React.FC<SparklineProps> = ({
  values,
  label,
  max = 100,
  tone = 'var(--nx-accent-fg)',
  width = 88,
  height = 28,
}) => {
  const gradId = useId().replace(/:/g, '');
  if (values.length < 2) {
    return <span className="block" style={{ width, height }} aria-hidden="true" />;
  }

  const safeMax = max > 0 ? max : 100;
  const stepX = width / (values.length - 1);
  const coords = values.map((value, index) => {
    const clamped = Math.max(0, Math.min(safeMax, value));
    return {
      x: index * stepX,
      y: height - (clamped / safeMax) * (height - 4) - 2,
    };
  });
  const line = buildSmoothSpline(coords);
  const lastCoord = coords[coords.length - 1]!;
  const area = `${line} L${width.toFixed(2)},${height} L0,${height} Z`;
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
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity={0.28} />
          <stop offset="100%" stopColor={tone} stopOpacity={0.01} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path d={line} fill="none" stroke={tone} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastCoord.x} cy={lastCoord.y} r={2.5} fill={tone} />
    </svg>
  );
};

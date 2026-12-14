import React from 'react';

type MeterTone = 'accent' | 'success' | 'warning' | 'danger' | 'info';

const TONE_COLOR: Record<MeterTone, string> = {
  accent: 'var(--nx-accent-fg)',
  success: 'var(--nx-success)',
  warning: 'var(--nx-warning)',
  danger: 'var(--nx-danger)',
  info: 'var(--nx-info)',
};

export const MeterBar: React.FC<{
  value: number;
  max?: number;
  tone?: MeterTone;
  label: string;
}> = ({ value, max = 100, tone = 'accent', label }) => {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(value)}
      className="h-2 w-full rounded-full overflow-hidden"
      style={{
        backgroundColor: 'var(--nx-bg-subtle)',
        boxShadow: 'var(--nx-inset-well)',
      }}
    >
      <div
        className="h-full rounded-full transition-[width] duration-300"
        style={{
          width: `${pct}%`,
          backgroundColor: TONE_COLOR[tone],
        }}
      />
    </div>
  );
};

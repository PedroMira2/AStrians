import React from 'react';

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const TONE_STYLES: Record<Tone, React.CSSProperties> = {
  neutral: {
    backgroundColor: 'var(--nx-bg-subtle)',
    color: 'var(--nx-text-secondary)',
    borderColor: 'var(--nx-border)',
  },
  accent: {
    backgroundColor: 'var(--nx-accent-soft)',
    color: 'var(--nx-accent-fg)',
    borderColor: 'transparent',
  },
  success: {
    backgroundColor: 'var(--nx-success-soft)',
    color: 'var(--nx-success)',
    borderColor: 'transparent',
  },
  warning: {
    backgroundColor: 'var(--nx-warning-soft)',
    color: 'var(--nx-warning)',
    borderColor: 'transparent',
  },
  danger: {
    backgroundColor: 'var(--nx-danger-soft)',
    color: 'var(--nx-danger)',
    borderColor: 'transparent',
  },
  info: {
    backgroundColor: 'var(--nx-info-soft)',
    color: 'var(--nx-info)',
    borderColor: 'transparent',
  },
};

export const Badge: React.FC<{ tone?: Tone; className?: string; children: React.ReactNode }> = ({
  tone = 'neutral',
  className = '',
  children,
}) => (
  <span
    style={TONE_STYLES[tone]}
    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border leading-tight ${className}`}
  >
    {children}
  </span>
);

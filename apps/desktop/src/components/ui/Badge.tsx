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
    borderColor: 'rgba(196, 60, 11, 0.2)',
  },
  success: {
    backgroundColor: 'var(--nx-success-soft)',
    color: 'var(--nx-success)',
    borderColor: 'rgba(52, 211, 153, 0.22)',
  },
  warning: {
    backgroundColor: 'var(--nx-warning-soft)',
    color: 'var(--nx-warning)',
    borderColor: 'rgba(251, 191, 36, 0.22)',
  },
  danger: {
    backgroundColor: 'var(--nx-danger-soft)',
    color: 'var(--nx-danger)',
    borderColor: 'rgba(251, 113, 133, 0.22)',
  },
  info: {
    backgroundColor: 'var(--nx-info-soft)',
    color: 'var(--nx-info)',
    borderColor: 'rgba(56, 189, 248, 0.22)',
  },
};

export const Badge: React.FC<{ tone?: Tone; className?: string; children: React.ReactNode }> = ({
  tone = 'neutral',
  className = '',
  children,
}) => (
  <span
    style={TONE_STYLES[tone]}
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border leading-tight ${className}`}
  >
    {children}
  </span>
);

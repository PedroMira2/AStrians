import React from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';

type NoticeTone = 'info' | 'success' | 'warning' | 'error';

const NOTICE_MAP: Record<NoticeTone, { bg: string; color: string; Icon: React.FC<{ className?: string; style?: React.CSSProperties }> }> = {
  info: { bg: 'var(--nx-info-soft)', color: 'var(--nx-info)', Icon: Info },
  success: { bg: 'var(--nx-success-soft)', color: 'var(--nx-success)', Icon: CheckCircle2 },
  warning: { bg: 'var(--nx-warning-soft)', color: 'var(--nx-warning)', Icon: AlertTriangle },
  error: { bg: 'var(--nx-danger-soft)', color: 'var(--nx-danger)', Icon: AlertCircle },
};

export const Notice: React.FC<{
  tone?: NoticeTone;
  title?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'info', title, children, className = '' }) => {
  const { bg, color, Icon } = NOTICE_MAP[tone];
  return (
    <div
      role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}
      aria-live={tone === 'error' || tone === 'warning' ? 'assertive' : 'polite'}
      style={{
        backgroundColor: bg,
        borderColor: 'var(--nx-border)',
        borderLeftColor: color,
        color: 'var(--nx-text-primary)',
      }}
      className={`px-4 py-3 rounded-[var(--nx-radius-md)] border border-l-[3px] text-xs flex items-start gap-3 ${className}`}
    >
      <div
        className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5"
        style={{ backgroundColor: 'var(--nx-bg-raised)', color }}
        aria-hidden="true"
      >
        <Icon className="w-3.5 h-3.5" />
      </div>
      <div className="min-w-0 flex-1 space-y-0.5 leading-relaxed">
        {title && <div className="font-semibold text-[13px]">{title}</div>}
        <div style={{ color: 'var(--nx-text-secondary)' }}>{children}</div>
      </div>
    </div>
  );
};

import React from 'react';

interface PanelProps {
  title: string;
  titleId?: string;
  description?: string;
  actions?: React.ReactNode;
  flush?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const Panel: React.FC<PanelProps> = ({
  title,
  titleId,
  description,
  actions,
  flush = false,
  children,
  className = '',
}) => (
  <section
    className={`nx-surface overflow-hidden ${className}`}
    aria-labelledby={titleId}
  >
    <div
      className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
      style={{ borderColor: 'var(--nx-border)' }}
    >
      <div className="min-w-0">
        <h2
          id={titleId}
          className="text-sm font-semibold nx-display"
          style={{ color: 'var(--nx-text-primary)' }}
        >
          {title}
        </h2>
        {description && (
          <p className="text-xs mt-0.5" style={{ color: 'var(--nx-text-muted)' }}>
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    <div className={flush ? '' : 'p-5'}>{children}</div>
  </section>
);

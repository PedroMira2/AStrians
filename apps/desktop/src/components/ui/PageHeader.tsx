import React from 'react';

export const PageHeader: React.FC<{
  eyebrow?: string;
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ eyebrow, icon, title, description, actions }) => (
  <div
    className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b"
    style={{ borderColor: 'var(--nx-border)' }}
  >
    <div className="space-y-1.5 min-w-0">
      {eyebrow && (
        <div className="nx-kicker flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: 'var(--nx-accent-fg)' }}
            aria-hidden="true"
          />
          <span>{eyebrow}</span>
        </div>
      )}
      <div className="flex items-center gap-3">
        {icon && (
          <div
            className="w-9 h-9 rounded-[var(--nx-radius-md)] flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: 'var(--nx-bg-raised)',
              borderColor: 'var(--nx-border)',
              color: 'var(--nx-accent-fg)',
              boxShadow: 'var(--nx-shadow-card)',
            }}
            aria-hidden="true"
          >
            {icon}
          </div>
        )}
        <h1
          className="text-2xl sm:text-[1.65rem] font-semibold nx-display truncate"
          style={{ color: 'var(--nx-text-primary)' }}
        >
          {title}
        </h1>
      </div>
      {description && (
        <p className="text-sm max-w-2xl leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
          {description}
        </p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="nx-empty-well px-6 py-10 text-center flex flex-col items-center gap-2.5">
    {icon && (
      <div
        className="w-11 h-11 rounded-full flex items-center justify-center border mb-1"
        style={{
          backgroundColor: 'var(--nx-bg-raised)',
          borderColor: 'var(--nx-border)',
          color: 'var(--nx-text-muted)',
          boxShadow: 'var(--nx-shadow-card)',
        }}
      >
        {icon}
      </div>
    )}
    <div className="text-sm font-semibold nx-display" style={{ color: 'var(--nx-text-primary)' }}>
      {title}
    </div>
    <p className="text-xs max-w-md leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
      {description}
    </p>
    {action && <div className="pt-2">{action}</div>}
  </div>
);

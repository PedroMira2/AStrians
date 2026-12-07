import React from 'react';

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <div
    className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b"
    style={{ borderColor: 'var(--nx-border)' }}
  >
    <div className="space-y-1">
      <h1 className="text-xl font-semibold tracking-[-0.02em]" style={{ color: 'var(--nx-text-primary)' }}>
        {title}
      </h1>
      {description && (
        <p className="text-sm max-w-2xl" style={{ color: 'var(--nx-text-secondary)' }}>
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
  <div
    className="px-6 py-10 rounded-md border border-dashed text-center flex flex-col items-center gap-2"
    style={{ borderColor: 'var(--nx-border-strong)', backgroundColor: 'var(--nx-bg-surface)' }}
  >
    {icon && <div style={{ color: 'var(--nx-text-muted)' }}>{icon}</div>}
    <div className="text-sm font-medium" style={{ color: 'var(--nx-text-primary)' }}>
      {title}
    </div>
    <p className="text-xs max-w-md" style={{ color: 'var(--nx-text-secondary)' }}>
      {description}
    </p>
    {action && <div className="pt-2">{action}</div>}
  </div>
);

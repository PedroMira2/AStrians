import React from 'react';

export interface FilterPillItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface FilterPillsProps<T extends string> {
  items: FilterPillItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel: string;
}

export function FilterPills<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel,
}: FilterPillsProps<T>) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap items-center gap-1.5">
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(item.id)}
            style={{
              backgroundColor: active ? 'var(--nx-accent-soft)' : 'var(--nx-bg-surface)',
              borderColor: active ? 'var(--nx-accent)' : 'var(--nx-border)',
              color: active ? 'var(--nx-text-primary)' : 'var(--nx-text-secondary)',
            }}
            className="px-2.5 py-1 rounded-md border text-xs font-medium flex items-center gap-1.5 hover:border-[color:var(--nx-border-strong)] transition-colors"
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="tabular-nums text-[11px]" style={{ color: 'var(--nx-text-muted)' }}>
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

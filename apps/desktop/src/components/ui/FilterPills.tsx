import React, { useRef } from 'react';
import { SlidingIndicator } from '../motion/SlidingIndicator.js';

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
  const trackRef = useRef<HTMLDivElement | null>(null);

  return (
    <div
      ref={trackRef}
      role="group"
      aria-label={ariaLabel}
      className="relative inline-flex flex-wrap items-center gap-1 nx-pill-track"
    >
      <SlidingIndicator containerRef={trackRef} activeKey={activeId} />
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            data-nx-active={active ? 'true' : undefined}
            aria-pressed={active}
            onClick={() => onChange(item.id)}
            style={{
              color: active ? 'var(--nx-text-primary)' : 'var(--nx-text-secondary)',
            }}
            className="relative z-10 px-2.5 py-1 rounded-[var(--nx-radius-sm)] text-xs font-medium flex items-center gap-1.5 transition-colors"
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className="tabular-nums font-mono text-[10px] px-1.5 py-0.5 rounded-full leading-none"
                style={{
                  backgroundColor: active ? 'var(--nx-accent-soft)' : 'var(--nx-bg-surface)',
                  color: active ? 'var(--nx-accent-fg)' : 'var(--nx-text-muted)',
                }}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

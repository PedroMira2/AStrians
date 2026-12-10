import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: React.FC<{ className?: string }>;
  count?: number;
}

interface TabsProps<T extends string> {
  items: TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  idPrefix?: string;
}

export function Tabs<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel,
  idPrefix = 'nx',
}: TabsProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const element = listRef.current;
    if (!element) return;

    const update = () => {
      setCanScrollLeft(element.scrollLeft > 4);
      setCanScrollRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 4);
    };

    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [items.length]);

  const scrollBy = (delta: number) => {
    listRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const focusAndSelect = (nextIdx: number) => {
    const next = items[nextIdx];
    if (!next) return;
    onChange(next.id);
    buttonRefs.current[nextIdx]?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusAndSelect((idx + 1) % items.length);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusAndSelect((idx - 1 + items.length) % items.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusAndSelect(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusAndSelect(items.length - 1);
    }
  };

  return (
    <div className="relative">
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        className="flex flex-nowrap sm:flex-wrap gap-1 border-b overflow-x-auto"
        style={{ borderColor: 'var(--nx-border)' }}
      >
        {items.map((item, idx) => {
          const Icon = item.icon;
          const selected = item.id === activeId;
          return (
            <button
              key={item.id}
              ref={(el) => {
                buttonRefs.current[idx] = el;
              }}
              id={`${idPrefix}-tab-${item.id}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`${idPrefix}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(item.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              style={{
                color: selected ? 'var(--nx-accent-fg)' : 'var(--nx-text-secondary)',
                borderBottomColor: selected ? 'var(--nx-accent-fg)' : 'transparent',
              }}
              className="px-3 py-2 min-h-[40px] shrink-0 whitespace-nowrap text-xs sm:text-sm font-medium border-b-2 -mb-px flex items-center gap-1.5 hover:text-[color:var(--nx-text-primary)] transition-colors"
            >
              {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
                  style={{
                    backgroundColor: selected ? 'var(--nx-accent-soft)' : 'var(--nx-bg-subtle)',
                    color: selected ? 'var(--nx-accent-fg)' : 'var(--nx-text-muted)',
                  }}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {canScrollLeft && (
        <div
          className="absolute inset-y-0 left-0 w-8 flex items-center justify-start pointer-events-none"
          style={{ background: 'linear-gradient(to right, var(--nx-bg-canvas), transparent)' }}
        >
          <button
            type="button"
            tabIndex={-1}
            onClick={() => scrollBy(-180)}
            className="pointer-events-auto p-0.5 rounded-md hover:bg-[color:var(--nx-bg-hover)]"
            style={{ color: 'var(--nx-text-muted)' }}
            aria-label="Deslocar separadores para a esquerda"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {canScrollRight && (
        <div
          className="absolute inset-y-0 right-0 w-8 flex items-center justify-end pointer-events-none"
          style={{ background: 'linear-gradient(to left, var(--nx-bg-canvas), transparent)' }}
        >
          <button
            type="button"
            tabIndex={-1}
            onClick={() => scrollBy(180)}
            className="pointer-events-auto p-0.5 rounded-md hover:bg-[color:var(--nx-bg-hover)]"
            style={{ color: 'var(--nx-text-muted)' }}
            aria-label="Deslocar separadores para a direita"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

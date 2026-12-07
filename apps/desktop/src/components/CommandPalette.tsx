import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';

export interface PaletteItem {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  action: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  items: PaletteItem[];
}

export const CommandPalette: React.FC<Props> = ({ open, onClose, items }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setActiveIndex(0);
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.shortcut ?? '').toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const activeItem = filtered[activeIndex];

  useEffect(() => {
    if (!open || !activeItem) return;
    const el = listRef.current?.querySelector(`#nx-pal-${activeItem.id}`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, activeItem, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-16 sm:pt-20 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl nx-overlay overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-3 px-4 py-3 border-b focus-within:border-[color:var(--nx-accent)] transition-colors"
          style={{ borderColor: 'var(--nx-border)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
          <label htmlFor="nx-palette-input" className="sr-only">
            Pesquisar comandos e módulos
          </label>
          <input
            id="nx-palette-input"
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="nx-palette-list"
            aria-activedescendant={activeItem ? `nx-pal-${activeItem.id}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (filtered.length > 0) setActiveIndex((i) => (i + 1) % filtered.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (filtered.length > 0) setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
              } else if (e.key === 'Enter' && activeItem) {
                e.preventDefault();
                activeItem.action();
                onClose();
              }
            }}
            placeholder="Ir para módulo, ferramenta ou ação..."
            className="w-full bg-transparent text-sm focus:outline-none"
            style={{ color: 'var(--nx-text-primary)' }}
          />
          <kbd
            className="text-[11px] px-1.5 py-0.5 rounded font-mono border shrink-0"
            style={{
              backgroundColor: 'var(--nx-bg-subtle)',
              borderColor: 'var(--nx-border)',
              color: 'var(--nx-text-muted)',
            }}
          >
            ESC
          </kbd>
        </div>

        <div
          ref={listRef}
          id="nx-palette-list"
          role="listbox"
          aria-label="Comandos disponíveis"
          className="max-h-72 overflow-y-auto divide-y"
          style={{ borderColor: 'var(--nx-border)' }}
        >
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm" style={{ color: 'var(--nx-text-muted)' }}>
              Sem resultados para "{query}".
            </div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  id={`nx-pal-${item.id}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.action();
                    onClose();
                  }}
                  style={{
                    backgroundColor: selected ? 'var(--nx-accent-soft)' : 'transparent',
                    borderColor: 'var(--nx-border)',
                    borderLeftColor: selected ? 'var(--nx-accent)' : 'transparent',
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors border-l-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate" style={{ color: 'var(--nx-text-primary)' }}>
                      {item.label}
                    </div>
                    <div className="text-xs truncate" style={{ color: 'var(--nx-text-muted)' }}>
                      {item.group}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.shortcut && (
                      <kbd
                        className="text-[10px] px-1.5 py-0.5 rounded font-mono border"
                        style={{
                          backgroundColor: 'var(--nx-bg-subtle)',
                          borderColor: 'var(--nx-border)',
                          color: 'var(--nx-text-secondary)',
                        }}
                      >
                        {item.shortcut}
                      </kbd>
                    )}
                    <ArrowRight
                      className="w-4 h-4"
                      style={{ color: selected ? 'var(--nx-accent-fg)' : 'var(--nx-text-muted)' }}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Barra de ações estilo Raycast */}
        <div
          className="px-4 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums"
          style={{
            backgroundColor: 'var(--nx-bg-subtle)',
            borderColor: 'var(--nx-border)',
            color: 'var(--nx-text-muted)',
          }}
        >
          <div className="flex items-center gap-3">
            <span>
              <kbd className="font-mono">↑↓</kbd> Navegar
            </span>
            <span>
              <kbd className="font-mono">Enter</kbd> Executar
            </span>
            <span>
              <kbd className="font-mono">Esc</kbd> Fechar
            </span>
          </div>
          <span>{filtered.length} comando(s)</span>
        </div>
      </div>
    </div>
  );
};

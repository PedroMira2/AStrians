import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Search } from 'lucide-react';
import { useModalFocus } from '../hooks/useModalFocus.js';
import { buildPaletteSections } from '../lib/palette.js';
import { getModalRoot } from '../lib/portal.js';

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

const RECENTS_KEY = 'nx-palette-recents';
const RECENTS_LIMIT = 5;

function readRecents(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === 'string').slice(0, RECENTS_LIMIT);
  } catch {
    return [];
  }
}

export const CommandPalette: React.FC<Props> = ({ open, onClose, items }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>(readRecents);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useModalFocus(panelRef, open, { initialFocusRef: inputRef, onEscape: onClose });

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setActiveIndex(0);
      setRecentIds(readRecents());
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  const { flat, sections } = useMemo(
    () => buildPaletteSections(items, query, recentIds),
    [items, query, recentIds]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (activeIndex > flat.length - 1) setActiveIndex(Math.max(0, flat.length - 1));
  }, [flat.length, activeIndex]);

  const activeItem = flat[activeIndex];

  useEffect(() => {
    if (!open || !activeItem) return;
    const el = listRef.current?.querySelector(`#nx-pal-${activeItem.id}`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, activeItem, open]);

  const runItem = useCallback(
    (item: PaletteItem) => {
      const next = [item.id, ...readRecents().filter((id) => id !== item.id)].slice(0, RECENTS_LIMIT);
      try {
        window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
      } catch {
        // Recents are a convenience; storage may be unavailable.
      }
      setRecentIds(next);
      item.action();
      onClose();
    },
    [onClose]
  );

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-16 sm:pt-20 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
      onClick={onClose}
    >
      <div
        ref={panelRef}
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
            ref={inputRef}
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="nx-palette-list"
            aria-activedescendant={activeItem ? `nx-pal-${activeItem.id}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (flat.length > 0) setActiveIndex((i) => (i + 1) % flat.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (flat.length > 0) setActiveIndex((i) => (i - 1 + flat.length) % flat.length);
              } else if (e.key === 'Enter' && activeItem) {
                e.preventDefault();
                runItem(activeItem);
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
          className="max-h-72 overflow-y-auto"
          style={{ borderColor: 'var(--nx-border)' }}
        >
          {flat.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm" style={{ color: 'var(--nx-text-muted)' }}>
              Sem resultados para &quot;{query}&quot;.
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.group} role="group" aria-label={section.group}>
                <div
                  className="px-4 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider sticky top-0"
                  style={{ color: 'var(--nx-text-muted)', backgroundColor: 'var(--nx-bg-elevated)' }}
                >
                  {section.group}
                </div>
                {section.items.map(({ item, index }) => {
                  const selected = index === activeIndex;
                  return (
                    <button
                      key={item.id}
                      id={`nx-pal-${item.id}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => runItem(item)}
                      style={{
                        backgroundColor: selected ? 'var(--nx-accent-soft)' : 'transparent',
                        borderLeftColor: selected ? 'var(--nx-accent)' : 'transparent',
                      }}
                      className="w-full px-4 py-2 flex items-center justify-between gap-3 text-left transition-colors border-l-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate" style={{ color: 'var(--nx-text-primary)' }}>
                          {item.label}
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
                })}
              </div>
            ))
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
          <span>{flat.length} comando(s)</span>
        </div>
      </div>
    </div>,
    getModalRoot()
  );
};

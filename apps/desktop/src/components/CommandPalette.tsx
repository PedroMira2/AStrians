import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Command, Search } from 'lucide-react';
import { useModalFocus } from '../hooks/useModalFocus.js';
import { useAnimatedPresence } from '../lib/motion.js';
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
  const { mounted, stage } = useAnimatedPresence(open, 140);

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

  if (!mounted) return null;

  const visible = stage === 'idle';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-16 sm:pt-20 px-4 transition-opacity duration-150"
      style={{ opacity: visible ? 1 : 0 }}
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        className="w-full max-w-2xl nx-overlay overflow-hidden transition-[opacity,transform] duration-150"
        style={{
          opacity: visible ? 1 : 0,
          transform: visible ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(0, -10px, 0) scale(0.975)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-3 px-5 py-3.5 border-b focus-within:border-[color:var(--nx-accent)] transition-colors"
          style={{ borderColor: 'var(--nx-border)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />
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
            className="w-full bg-transparent text-[15px] focus:outline-none"
            style={{ color: 'var(--nx-text-primary)' }}
          />
          <kbd className="nx-kbd shrink-0">ESC</kbd>
        </div>

        <div
          ref={listRef}
          id="nx-palette-list"
          role="listbox"
          aria-label="Comandos disponíveis"
          className="max-h-80 overflow-y-auto py-1.5"
        >
          {flat.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm" style={{ color: 'var(--nx-text-muted)' }}>
              Sem resultados para &quot;{query}&quot;.
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.group} role="group" aria-label={section.group} className="mb-1">
                <div
                  className="px-5 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.09em] sticky top-0"
                  style={{ color: 'var(--nx-text-muted)', backgroundColor: 'var(--nx-bg-elevated)' }}
                >
                  {section.group}
                </div>
                <div className="px-2 space-y-0.5">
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
                          borderColor: selected ? 'rgba(196, 60, 11, 0.22)' : 'transparent',
                        }}
                        className="w-full px-3.5 py-2.5 rounded-[var(--nx-radius-md)] border flex items-center justify-between gap-3 text-left transition-colors"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: selected ? 'var(--nx-accent-fg)' : 'var(--nx-border-strong)' }}
                            aria-hidden="true"
                          />
                          <span className="text-[13px] font-medium truncate" style={{ color: 'var(--nx-text-primary)' }}>
                            {item.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.shortcut && <kbd className="nx-kbd">{item.shortcut}</kbd>}
                          <ArrowRight
                            className="w-3.5 h-3.5 transition-transform"
                            style={{
                              color: selected ? 'var(--nx-accent-fg)' : 'var(--nx-text-muted)',
                              transform: selected ? 'translateX(2px)' : 'translateX(0)',
                            }}
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div
          className="px-5 py-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums"
          style={{
            backgroundColor: 'var(--nx-bg-subtle)',
            borderColor: 'var(--nx-border)',
            color: 'var(--nx-text-muted)',
          }}
        >
          <div className="flex items-center gap-3.5">
            <span className="inline-flex items-center gap-1">
              <kbd className="nx-kbd">↑↓</kbd> Navegar
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="nx-kbd">Enter</kbd> Executar
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="nx-kbd">Esc</kbd> Fechar
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono">
            <Command className="w-3 h-3" aria-hidden="true" />
            {flat.length} comando(s)
          </span>
        </div>
      </div>
    </div>,
    getModalRoot()
  );
};

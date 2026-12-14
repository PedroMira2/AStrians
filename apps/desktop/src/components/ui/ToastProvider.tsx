import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { getToastRoot } from '../../lib/portal.js';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastInput {
  tone?: ToastTone;
  text: string;
  title?: string;
  /** `0` keeps the toast until the user closes it. */
  durationMs?: number;
}

interface ToastRecord {
  id: number;
  tone: ToastTone;
  text: string;
  title?: string;
}

interface ToastContextValue {
  toast: (input: ToastInput | string) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_META: Record<ToastTone, { color: string; bg: string; Icon: React.FC<{ className?: string; style?: React.CSSProperties }>; duration: number }> = {
  success: { color: 'var(--nx-success)', bg: 'var(--nx-success-soft)', Icon: CheckCircle2, duration: 4500 },
  info: { color: 'var(--nx-info)', bg: 'var(--nx-info-soft)', Icon: Info, duration: 4500 },
  warning: { color: 'var(--nx-warning)', bg: 'var(--nx-warning-soft)', Icon: AlertTriangle, duration: 6000 },
  error: { color: 'var(--nx-danger)', bg: 'var(--nx-danger-soft)', Icon: AlertCircle, duration: 8000 },
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const nextIdRef = useRef(0);
  const timersRef = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput | string) => {
      const data = typeof input === 'string' ? { text: input } : input;
      const tone = data.tone ?? 'info';
      const id = ++nextIdRef.current;
      setToasts((prev) => [...prev.slice(-3), { id, tone, text: data.text, title: data.title }]);
      const durationMs = data.durationMs ?? TONE_META[tone].duration;
      if (durationMs > 0) {
        timersRef.current.set(id, window.setTimeout(() => dismiss(id), durationMs));
      }
    },
    [dismiss]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          className="fixed bottom-5 right-5 z-[60] flex w-[min(25rem,calc(100vw-2rem))] flex-col gap-2.5 pointer-events-none"
          aria-live="polite"
          aria-atomic="false"
        >
          {toasts.map((item) => {
            const { color, bg, Icon } = TONE_META[item.tone];
            return (
              <div
                key={item.id}
                role={item.tone === 'error' ? 'alert' : 'status'}
                className="pointer-events-auto nx-overlay px-4 py-3 flex items-start gap-3 text-xs"
                style={{ borderLeft: `3px solid ${color}` }}
              >
                <div
                  className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                  style={{ backgroundColor: bg, color }}
                  aria-hidden="true"
                >
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5 leading-relaxed">
                  {item.title && (
                    <div className="font-semibold text-[13px]" style={{ color: 'var(--nx-text-primary)' }}>
                      {item.title}
                    </div>
                  )}
                  <div style={{ color: 'var(--nx-text-secondary)' }}>{item.text}</div>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  className="p-1 rounded-[var(--nx-radius-xs)] nx-hover-row shrink-0"
                  aria-label="Fechar notificação"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>,
        getToastRoot()
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast deve ser usado dentro de ToastProvider.');
  return context;
}

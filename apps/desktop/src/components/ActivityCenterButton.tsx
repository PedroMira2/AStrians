import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AuditLogEntry, TaskRecord } from '@nexus/contracts';
import { Bell, CheckCircle2, Trash2, X } from 'lucide-react';
import { getModalRoot } from '../lib/portal.js';
import { MeterBar } from './ui/MeterBar.js';

interface ActivityCenterButtonProps {
  tasks: TaskRecord[];
  auditLogs: AuditLogEntry[];
  onClearAudit: () => void;
}

const SEVERITY_COLOR: Record<AuditLogEntry['severity'], string> = {
  info: 'var(--nx-info)',
  warning: 'var(--nx-warning)',
  error: 'var(--nx-danger)',
  critical: 'var(--nx-danger)',
};

export const ActivityCenterButton: React.FC<ActivityCenterButtonProps> = ({
  tasks,
  auditLogs,
  onClearAudit,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const runningTasks = tasks.filter((t) => t.status === 'running');
  const badgeCount = runningTasks.length;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative p-2 rounded-full border nx-control nx-hover-row shrink-0"
        style={{
          backgroundColor: open ? 'var(--nx-accent-soft)' : 'var(--nx-bg-raised)',
          borderColor: open ? 'var(--nx-accent)' : 'var(--nx-border)',
          color: open ? 'var(--nx-accent-fg)' : 'var(--nx-text-secondary)',
          boxShadow: 'var(--nx-shadow-card)',
        }}
        aria-label="Centro de atividade e notificações"
        aria-expanded={open}
      >
        <Bell className="w-4 h-4" />
        {badgeCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-mono font-semibold flex items-center justify-center"
            style={{ backgroundColor: 'var(--nx-accent)', color: 'var(--nx-accent-contrast)' }}
          >
            {badgeCount}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Centro de atividade"
            className="fixed top-16 right-4 sm:right-6 z-50 w-[min(24rem,calc(100vw-2rem))] max-h-[75vh] flex flex-col rounded-[var(--nx-radius-lg)] border overflow-hidden"
            style={{
              backgroundColor: 'var(--nx-bg-raised)',
              borderColor: 'var(--nx-border-strong)',
              boxShadow: 'var(--nx-shadow-overlay)',
            }}
          >
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--nx-border)' }}
            >
              <div>
                <div className="text-xs font-semibold nx-display" style={{ color: 'var(--nx-text-primary)' }}>
                  Centro de Atividade
                </div>
                <div className="text-[10px] font-mono" style={{ color: 'var(--nx-text-muted)' }}>
                  {runningTasks.length} em curso · {auditLogs.length} eventos
                </div>
              </div>
              <div className="flex items-center gap-1">
                {auditLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearAudit}
                    className="p-1.5 rounded-[var(--nx-radius-xs)] nx-hover-row"
                    style={{ color: 'var(--nx-text-muted)' }}
                    aria-label="Limpar histórico de eventos"
                    title="Limpar histórico"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-[var(--nx-radius-xs)] nx-hover-row"
                  style={{ color: 'var(--nx-text-muted)' }}
                  aria-label="Fechar centro de atividade"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-3 space-y-3">
              {runningTasks.length > 0 && (
                <div className="space-y-1.5">
                  <div className="nx-kicker px-1">Tarefas Ativas</div>
                  {runningTasks.map((task) => (
                    <div key={task.id} className="nx-subtle p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium truncate" style={{ color: 'var(--nx-text-primary)' }}>
                          {task.title}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums" style={{ color: 'var(--nx-accent-fg)' }}>
                          {Math.round(task.progress)}%
                        </span>
                      </div>
                      <MeterBar value={task.progress} tone="accent" label={task.title} />
                      {task.message && (
                        <div className="text-[10px] truncate" style={{ color: 'var(--nx-text-muted)' }}>
                          {task.message}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="nx-kicker px-1">Eventos Recentes</div>
                {auditLogs.length === 0 ? (
                  <div className="nx-empty-well py-6 text-center text-xs" style={{ color: 'var(--nx-text-muted)' }}>
                    <CheckCircle2 className="w-4 h-4 mx-auto mb-1.5 opacity-60" aria-hidden="true" />
                    Sem eventos registados nesta sessão.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {auditLogs.slice(0, 12).map((entry, idx) => (
                      <div
                        key={entry.id ?? `${entry.createdAt}-${idx}`}
                        className="px-2.5 py-2 rounded-[var(--nx-radius-sm)] border text-xs flex items-start gap-2"
                        style={{
                          backgroundColor: 'var(--nx-bg-surface)',
                          borderColor: 'var(--nx-border)',
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
                          style={{ backgroundColor: SEVERITY_COLOR[entry.severity] }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] truncate" style={{ color: 'var(--nx-accent-fg)' }}>
                              [{entry.moduleId}]
                            </span>
                            <span className="font-mono text-[10px] shrink-0" style={{ color: 'var(--nx-text-muted)' }}>
                              {new Date(entry.createdAt).toLocaleTimeString('pt-PT', {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                          </div>
                          <div className="font-medium truncate mt-0.5" style={{ color: 'var(--nx-text-primary)' }}>
                            {entry.action}
                          </div>
                          {entry.details && (
                            <div className="text-[11px] truncate" style={{ color: 'var(--nx-text-muted)' }}>
                              {entry.details}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          getModalRoot()
        )}
    </>
  );
};

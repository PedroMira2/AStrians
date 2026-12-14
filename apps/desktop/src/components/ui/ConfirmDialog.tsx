import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { useModalFocus } from '../../hooks/useModalFocus.js';
import { useAnimatedPresence } from '../../lib/motion.js';
import { getModalRoot } from '../../lib/portal.js';
import { Button } from './Button.js';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, stage } = useAnimatedPresence(open, 140);

  useModalFocus(panelRef, open, { initialFocusRef: cancelRef, onEscape: onCancel });

  if (!mounted) return null;

  const visible = stage === 'idle';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 transition-opacity duration-150"
      style={{ opacity: visible ? 1 : 0 }}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="nx-confirm-title"
      aria-describedby="nx-confirm-desc"
      onClick={onCancel}
    >
      <div
        ref={panelRef}
        className="w-full max-w-md p-6 space-y-5 nx-overlay transition-[opacity,transform] duration-150"
        style={{
          opacity: visible ? 1 : 0,
          transform: visible ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(0, 8px, 0) scale(0.97)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{
              backgroundColor: danger ? 'var(--nx-danger-soft)' : 'var(--nx-warning-soft)',
              color: danger ? 'var(--nx-danger)' : 'var(--nx-warning)',
            }}
            aria-hidden="true"
          >
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <h2 id="nx-confirm-title" className="text-base font-semibold nx-display">
              {title}
            </h2>
            <p id="nx-confirm-desc" className="text-xs leading-relaxed break-words" style={{ color: 'var(--nx-text-secondary)' }}>
              {description}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button ref={cancelRef} variant="secondary" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button ref={confirmRef} variant={danger ? 'danger' : 'primary'} size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    getModalRoot()
  );
};

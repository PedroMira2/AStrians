import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { useModalFocus } from '../../hooks/useModalFocus.js';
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

  useModalFocus(panelRef, open, { initialFocusRef: cancelRef, onEscape: onCancel });

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="nx-confirm-title"
      aria-describedby="nx-confirm-desc"
      onClick={onCancel}
    >
      <div
        ref={panelRef}
        className="w-full max-w-md p-5 space-y-4 nx-overlay"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="w-5 h-5 shrink-0 mt-0.5"
            style={{ color: danger ? 'var(--nx-danger)' : 'var(--nx-warning)' }}
            aria-hidden="true"
          />
          <div className="space-y-1 min-w-0">
            <h2 id="nx-confirm-title" className="text-sm font-semibold">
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

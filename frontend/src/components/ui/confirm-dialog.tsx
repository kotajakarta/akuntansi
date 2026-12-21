import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useT } from '@/lib/i18n/translations';
import { Button } from './button';

export type ConfirmDialogProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
};

/**
 * Dialog konfirmasi native <dialog> dengan autoFocus pada tombol aman (Batal)
 * untuk aksi destruktif sesuai Modern Web Guidance (`dialog`).
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = true,
  loading = false,
}: ConfirmDialogProps): ReactNode {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = (): void => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  if (!open) return null;

  return (
    <dialog ref={ref} aria-labelledby={titleId} className="overflow-visible">
      <div className="w-[430px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow-dialog)] animate-[dialog-in_150ms_ease-out]">
        <div className="flex items-start gap-3.5">
          {destructive ? (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive-muted text-destructive">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
          ) : null}
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-semibold tracking-[-0.015em] text-fg">
              {title}
            </h1>
            <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">{description}</p>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose} autoFocus disabled={loading}>
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button variant={destructive ? 'destructive' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel ?? t('common.delete')}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

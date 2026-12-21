import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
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
  confirmLabel = 'Hapus',
  cancelLabel = 'Batal',
  destructive = true,
  loading = false,
}: ConfirmDialogProps): ReactNode {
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
      <div className="w-[420px] max-w-[calc(100vw-2rem)] rounded-md border border-border bg-surface p-5 shadow-lg">
        <div className="flex items-start gap-3">
          {destructive ? (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-destructive-muted text-destructive">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
          ) : null}
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-semibold text-fg">
              {title}
            </h1>
            <p className="mt-1 text-sm text-fg-muted">{description}</p>
          </div>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose} autoFocus disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? 'destructive' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

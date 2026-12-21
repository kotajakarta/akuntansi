import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useT } from '@/lib/i18n/translations';
import { cn } from '@/lib/utils';
import { Button } from './button';

export type ModalDialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: ReactNode;
  footer?: ReactNode;
};

const SIZE_MAP = {
  sm: 'w-[420px]',
  md: 'w-[540px]',
  lg: 'w-[720px]',
  xl: 'w-[920px]',
} as const;

/**
 * Modal berbasis elemen native <dialog> + showModal() sesuai Modern Web Guidance (`dialog`).
 * Tanpa role="dialog", aria-modal, focus trap manual, atau body overflow:hidden.
 */
export function ModalDialog({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
}: ModalDialogProps): ReactNode {
  const { bi } = useT();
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
      <div
        className={cn(
          'flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-border bg-surface shadow-[var(--shadow-dialog)] animate-[dialog-in_150ms_ease-out]',
          SIZE_MAP[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-semibold tracking-[-0.015em] text-fg">
              {title}
            </h1>
            {description ? <p className="mt-0.5 text-xs text-fg-muted">{description}</p> : null}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={bi('Tutup dialog', 'Close dialog')} className="h-8 w-8 shrink-0">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <div className="flex items-center justify-end gap-2 border-t border-border bg-surface-subtle/60 px-6 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}

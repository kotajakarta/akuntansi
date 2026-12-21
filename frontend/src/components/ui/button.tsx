import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'icon';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-fg hover:bg-primary-hover border border-transparent ' +
    'shadow-[0_1px_1px_rgb(10_37_64/0.12),inset_0_1px_0_rgb(255_255_255/0.18)] active:translate-y-[0.5px]',
  secondary:
    'bg-surface-subtle text-fg hover:bg-surface-hover hover:border-border-strong border border-border shadow-[var(--shadow-xs)]',
  outline:
    'bg-surface text-fg hover:bg-surface-subtle hover:border-border-strong border border-border shadow-[var(--shadow-xs)]',
  ghost: 'bg-transparent text-fg-muted hover:text-fg hover:bg-surface-hover border border-transparent',
  destructive:
    'bg-destructive text-destructive-fg hover:bg-destructive-hover border border-transparent ' +
    'shadow-[0_1px_1px_rgb(10_37_64/0.12),inset_0_1px_0_rgb(255_255_255/0.16)] active:translate-y-[0.5px]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-[13px] gap-2',
  icon: 'h-8 w-8 p-0',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', loading = false, disabled, children, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center rounded-lg font-medium tracking-[-0.005em] transition-all duration-150',
        'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring',
        'disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});

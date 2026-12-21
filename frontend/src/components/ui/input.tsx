import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const BASE_CONTROL =
  'w-full rounded-lg border border-border bg-surface px-3 text-[13px] text-fg placeholder:text-fg-subtle ' +
  'shadow-[var(--shadow-xs)] transition-all duration-150 hover:border-border-strong ' +
  'focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring ' +
  'disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={cn(BASE_CONTROL, 'h-9', className)} {...props} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...props },
  ref,
) {
  return (
    <select ref={ref} className={cn(BASE_CONTROL, 'select-control h-9 pr-8 cursor-pointer', className)} {...props}>
      {children}
    </select>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...props },
  ref,
) {
  return <textarea ref={ref} className={cn(BASE_CONTROL, 'min-h-[84px] py-2', className)} {...props} />;
});

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Checkbox(
  { className, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      type="checkbox"
      className={cn(
        'h-4 w-4 rounded border-border-strong text-primary transition-shadow focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring cursor-pointer',
        className,
      )}
      {...props}
    />
  );
});

import { forwardRef, type InputHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Red border + aria-invalid when the field failed validation (§5.4). */
  invalid?: boolean;
}

/** 36px input on card surface with 1px --input border and cyan focus ring (§5.4). */
export const Input = forwardRef<HTMLInputElement, InputProps>(({ className, invalid, ...props }, ref) => (
  <input
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(
      'h-9 w-full rounded-md border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
      invalid ? 'border-destructive' : 'border-input',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

/** Wraps an input with a mono muted unit adornment: `fps`, `kbps`, `frames` (§5.4). */
export function InputWithSuffix({ suffix, children, className }: { suffix: string; children: ReactNode; className?: string }): ReactElement {
  return (
    <div className={cn('relative', className)}>
      {children}
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground/70" aria-hidden>
        {suffix}
      </span>
    </div>
  );
}

import { forwardRef, type SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Muted chevron rendered as a background image so the native control keeps full keyboard/AT support. */
const CHEVRON =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='none'%3E%3Cpath d='m2.5 4.5 3.5 3.5 3.5-3.5' stroke='%238A96A8' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E\")";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}

/** Styled native select — 36px, card surface, --input border, cyan focus ring (§5.4). */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(({ className, invalid, ...props }, ref) => (
  <select
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(
      'h-9 w-full appearance-none rounded-md border bg-card bg-no-repeat pl-3 pr-8 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
      invalid ? 'border-destructive' : 'border-input',
      className,
    )}
    style={{ backgroundImage: CHEVRON, backgroundPosition: 'right 12px center' }}
    {...props}
  />
));
Select.displayName = 'Select';

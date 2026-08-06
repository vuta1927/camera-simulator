import { forwardRef, type LabelHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Form label token (§2): 12/16 Plex Sans 500, uppercase, +0.08em tracking, 8px gap to input. */
export const Label = forwardRef<HTMLLabelElement, LabelHTMLAttributes<HTMLLabelElement>>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn('mb-2 block text-xs font-medium uppercase leading-4 tracking-[0.08em] text-muted-foreground', className)}
    {...props}
  />
));
Label.displayName = 'Label';

import type { ReactElement, ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface FormFieldProps {
  label: string;
  htmlFor?: string;
  /** Muted suffix rendered after the label, e.g. "— optional". */
  labelSuffix?: string;
  error?: string;
  help?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Label + control + red validation message with icon prefix (§5.4). */
export function FormField({ label, htmlFor, labelSuffix, error, help, children, className }: FormFieldProps): ReactElement {
  return (
    <div className={className}>
      <Label htmlFor={htmlFor}>
        {label}
        {labelSuffix ? <span className="normal-case tracking-normal text-muted-foreground/60"> {labelSuffix}</span> : null}
      </Label>
      {children}
      {error ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-[13px] text-destructive" role="alert">
          <CircleAlert className="mt-[3px] h-3.5 w-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : help ? (
        <div className="mt-1.5 text-[13px] text-muted-foreground">{help}</div>
      ) : null}
    </div>
  );
}

/** One-line explainer below segmented toggles. */
export function ToggleExplainer({ children, className }: { children: ReactNode; className?: string }): ReactElement {
  return <p className={cn('mt-1.5 text-[13px] text-muted-foreground', className)}>{children}</p>;
}

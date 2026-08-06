import type { ReactElement } from 'react';
import { cn } from '@/lib/utils';

interface ProgressProps {
  /** 0–100 */
  value: number;
  className?: string;
  'aria-label'?: string;
}

/** Thin determinate progress bar (upload progress) — cyan fill on hairline track. */
export function Progress({ value, className, ...aria }: ProgressProps): ReactElement {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      {...aria}
      className={cn('h-1 w-full overflow-hidden rounded-full bg-border', className)}
    >
      <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${clamped}%` }} />
    </div>
  );
}

import type { ReactElement } from 'react';
import { cva } from 'class-variance-authority';
import type { StreamStatus } from '@shared/stream-types';
import { cn } from '@/lib/utils';

/**
 * Status pill per design guidelines §5.1 — always renders the text label
 * (never color-only). WAITING gets the dashed-hollow cyan treatment so it
 * cannot be confused with interactive/LIVE cyan.
 */
const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wide',
  {
    variants: {
      status: {
        RUNNING: 'border border-status-running/30 bg-status-running/10 text-status-running',
        STOPPED: 'border border-status-stopped/30 bg-status-stopped/10 text-status-stopped',
        ERROR: 'border border-status-error/30 bg-status-error/10 text-status-error',
        STARTING: 'border border-status-starting/30 bg-status-starting/10 text-status-starting',
        WAITING: 'border border-dashed border-status-waiting/50 bg-transparent text-status-waiting',
      },
    },
  },
);

const dotVariants: Record<StreamStatus, string> = {
  RUNNING: 'bg-status-running animate-pulse-ring',
  STOPPED: 'bg-status-stopped',
  ERROR: 'bg-status-error',
  STARTING: 'bg-status-starting animate-blink',
  // Hollow 1.5px ring, no fill — "awaiting signal" semantic.
  WAITING: 'border-[1.5px] border-status-waiting bg-transparent animate-blink-slow',
};

const labels: Record<StreamStatus, string> = {
  RUNNING: 'Running',
  STOPPED: 'Stopped',
  ERROR: 'Error',
  STARTING: 'Starting',
  WAITING: 'Waiting',
};

export function StreamStatusBadge({ status, className }: { status: StreamStatus; className?: string }): ReactElement {
  return (
    <span className={cn(badgeVariants({ status }), className)}>
      <span className={cn('h-2 w-2 rounded-full', dotVariants[status])} aria-hidden />
      {labels[status]}
    </span>
  );
}

import type { ReactElement } from 'react';
import type { StreamView } from '@/hooks/use-streams';
import { cn } from '@/lib/utils';

interface StatTileProps {
  label: string;
  value: number;
  valueClassName?: string;
  showRunningDot?: boolean;
}

function StatTile({ label, value, valueClassName, showRunningDot }: StatTileProps): ReactElement {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
      <p className={cn('mt-2 flex items-baseline gap-2 font-display text-[30px] font-bold leading-9', valueClassName)}>
        {value}
        {showRunningDot && value > 0 ? (
          <span className="h-2 w-2 -translate-y-0.5 rounded-full bg-status-running animate-pulse-ring" aria-hidden />
        ) : null}
      </p>
    </div>
  );
}

/** Dashboard stats row: Total · Running · Errors · Active readers (stat token, mono-feel numbers). */
export function StatsRow({ streams }: { streams: StreamView[] }): ReactElement {
  const running = streams.filter((s) => s.status === 'RUNNING').length;
  const errors = streams.filter((s) => s.status === 'ERROR').length;
  const readers = streams.reduce((sum, s) => sum + s.readers, 0);

  return (
    <section aria-label="Overview" className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatTile label="Total streams" value={streams.length} />
      <StatTile label="Running" value={running} valueClassName={running > 0 ? 'text-status-running' : undefined} showRunningDot />
      <StatTile label="Errors" value={errors} valueClassName={errors > 0 ? 'text-status-error' : undefined} />
      <StatTile label="Active readers" value={readers} />
    </section>
  );
}

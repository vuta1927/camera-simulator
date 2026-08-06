import { useEffect, useRef, useState, type ReactElement, type UIEvent } from 'react';
import type { StreamEventLevel } from '@shared/sse-types';
import { useStreamEvents } from '@/hooks/use-stream-events';
import { cn } from '@/lib/utils';

const LEVEL_CLASSES: Record<StreamEventLevel, string> = {
  info: 'text-muted-foreground',
  warn: 'text-status-starting',
  error: 'text-status-error',
  ok: 'text-status-running',
};

const LEVEL_LABELS: Record<StreamEventLevel, string> = {
  info: 'INFO ',
  warn: 'WARN ',
  error: 'ERROR',
  ok: 'OK   ',
};

/** HH:MM:SS.mmm local time per §5.9. */
function formatEventTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number, l = 2): string => String(n).padStart(l, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/**
 * Events log panel (§5.9): darkest surface, mono rows, level colors,
 * auto-scroll pinned to bottom with a "↓ latest" jump chip when scrolled up.
 * Fed by REST backfill + live SSE appends (use-stream-events).
 */
export function StreamEventsLog({ streamId, className }: { streamId: string; className?: string }): ReactElement {
  const events = useStreamEvents(streamId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);
  const count = events.data?.length ?? 0;

  // Auto-scroll on new events only while the user is pinned to the bottom.
  useEffect(() => {
    if (pinned && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [count, pinned]);

  const handleScroll = (e: UIEvent<HTMLDivElement>): void => {
    const el = e.currentTarget;
    setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  };

  const jumpToLatest = (): void => {
    setPinned(true);
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  };

  return (
    <section aria-label="Events log" className={cn('overflow-hidden rounded-lg border border-border bg-popover', className)}>
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Events</h2>
        {!pinned ? (
          <button
            type="button"
            onClick={jumpToLatest}
            className="rounded-md bg-secondary px-2 py-1 font-mono text-[11px] text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            ↓ latest
          </button>
        ) : null}
      </div>
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="max-h-[260px] overflow-y-auto p-2 font-mono text-xs leading-[18px]"
        role="log"
        aria-live="off"
      >
        {count === 0 ? (
          <p className="px-2 py-6 text-center text-muted-foreground/60">— no events —</p>
        ) : (
          (events.data ?? []).map((event, i) => (
            <p key={`${event.ts}-${i}`} className="whitespace-pre-wrap px-2 py-1">
              <span className="text-muted-foreground/50">{formatEventTime(event.ts)}</span>{'  '}
              <span className={LEVEL_CLASSES[event.level]}>{LEVEL_LABELS[event.level]}</span>{'  '}
              <span className="text-muted-foreground">{event.message}</span>
            </p>
          ))
        )}
      </div>
    </section>
  );
}

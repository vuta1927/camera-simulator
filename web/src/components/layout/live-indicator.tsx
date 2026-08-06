import type { ReactElement } from 'react';
import { useSseStatus } from '@/hooks/use-sse-stream-state';

/**
 * Header SSE connection indicator (§5.10): mono LIVE + pulsing cyan dot when
 * connected; amber blinking RECONNECTING… when the event stream is down.
 * Connection state — deliberately distinct from stream status colors.
 */
export function LiveIndicator(): ReactElement {
  const status = useSseStatus();
  const connected = status === 'connected';

  return (
    <span
      role="status"
      aria-live="polite"
      title={connected ? 'Live status via SSE' : 'Reconnecting to event stream'}
      className={
        connected
          ? 'hidden items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-primary sm:flex'
          : 'hidden items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-status-starting sm:flex'
      }
    >
      {connected ? (
        <>
          <span className="h-2 w-2 rounded-full bg-primary animate-pulse-ring-cyan" aria-hidden />
          Live
        </>
      ) : (
        <>
          <span className="h-2 w-2 rounded-full bg-status-starting animate-blink" aria-hidden />
          Reconnecting…
        </>
      )}
    </span>
  );
}

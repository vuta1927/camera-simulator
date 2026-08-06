import type { ReactElement } from 'react';
import type { StreamView } from '@/hooks/use-streams';
import { StreamCard } from '@/features/streams/stream-card';

/** Max simultaneous WHEP card players — protects CPU/GPU on busy dashboards. */
const MAX_LIVE_THUMBS = 4;

/** Responsive stream card grid: 1 col mobile / 2 ≥768 / 3 ≥1280 (§5.2). First 4 RUNNING cards get live thumbs. */
export function StreamGrid({ streams }: { streams: StreamView[] }): ReactElement {
  const liveThumbIds = new Set(
    streams
      .filter((s) => s.status === 'RUNNING')
      .slice(0, MAX_LIVE_THUMBS)
      .map((s) => s.id),
  );
  return (
    <section aria-label="Streams" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {streams.map((stream) => (
        <StreamCard key={stream.id} stream={stream} liveThumb={liveThumbIds.has(stream.id)} />
      ))}
    </section>
  );
}

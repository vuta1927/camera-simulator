import type { ReactElement } from 'react';
import type { StreamView } from '@/hooks/use-streams';
import { CopyUrlField } from '@/features/streams/copy-url-field';

/**
 * RTSP (or publish) URL panel on the detail page. For WAITING external
 * streams the same URL is what the publisher needs — label/hint flip.
 */
export function StreamUrlRow({ stream }: { stream: StreamView }): ReactElement {
  const isAwaitingPublisher = stream.sourceType === 'external' && stream.status === 'WAITING';
  return (
    <section aria-label="Stream URL" className="rounded-lg border border-border bg-card p-4">
      <p className="mb-2 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
        {isAwaitingPublisher ? 'Publish URL' : 'RTSP URL'}
      </p>
      <CopyUrlField url={stream.rtspUrl} copyLabel={isAwaitingPublisher ? 'Copy publish URL' : 'Copy RTSP URL'} />
      <p className="mt-2 truncate font-mono text-[11px] text-muted-foreground/60">
        {isAwaitingPublisher ? 'publish: ' : 'test: '}
        <span className="select-all text-muted-foreground">
          {isAwaitingPublisher ? `ffmpeg -re -i in.mp4 -c copy -f rtsp ${stream.rtspUrl}` : `ffplay ${stream.rtspUrl}`}
        </span>
      </p>
    </section>
  );
}

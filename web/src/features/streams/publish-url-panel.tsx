import type { ReactElement } from 'react';
import { Info } from 'lucide-react';
import { CopyUrlField } from '@/features/streams/copy-url-field';
import { useSystemInfo } from '@/hooks/use-system-info';

/** Builds the publish URL for a path from `/api/system` (rtspBase). */
export function usePublishUrl(path: string): string {
  const system = useSystemInfo();
  const base = system.data?.rtspBase ?? 'rtsp://…';
  return `${base}/${path || '…'}`;
}

/**
 * Cyan-tinted publish-URL info panel (§5.11): mono URL + copy, encoder hint,
 * publisher-decides note, and an ffmpeg one-liner. Live-updates as the user
 * types the path.
 */
export function PublishUrlPanel({ path }: { path: string }): ReactElement {
  const publishUrl = usePublishUrl(path);
  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
      <p className="mb-2 block text-xs font-medium uppercase leading-4 tracking-[0.08em] text-primary/80">Publish URL</p>
      <CopyUrlField url={publishUrl} copyLabel="Copy publish URL" />
      <p className="mt-2 text-[13px] text-muted-foreground">
        Point your encoder — ffmpeg, OBS, GStreamer — at this URL and start publishing.
      </p>
      <p className="mt-2 flex items-start gap-2 text-[13px] text-muted-foreground">
        <Info className="mt-[3px] h-3.5 w-3.5 shrink-0" aria-hidden />
        Codec, resolution, frame rate and bitrate are determined by the publisher — nothing is re-encoded on this
        server.
      </p>
      <p className="mt-2 truncate font-mono text-[11px] text-muted-foreground/60">
        e.g. <span className="select-all text-muted-foreground">ffmpeg -re -i in.mp4 -c copy -f rtsp {publishUrl}</span>
      </p>
    </div>
  );
}

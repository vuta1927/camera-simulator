import { useEffect, useState, type ReactElement } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/common/empty-state';
import { BrandLogo } from '@/components/layout/brand-logo';
import { DeleteStreamDialog } from '@/features/streams/delete-stream-dialog';
import { StreamConfigSummary } from '@/features/streams/stream-config-summary';
import { StreamDetailHeader } from '@/features/streams/stream-detail-header';
import { StreamEventsLog } from '@/features/streams/stream-events-log';
import { StreamFormDialog } from '@/features/streams/stream-form-dialog';
import { StreamPreviewFrame } from '@/features/streams/stream-preview-frame';
import { StreamUrlRow } from '@/features/streams/stream-url-row';
import { WhepPlayer } from '@/features/streams/whep-player';
import type { RuntimeMap } from '@/hooks/use-sse-stream-state';
import { useStreams, type StreamView } from '@/hooks/use-streams';
import { useWhepUrl } from '@/hooks/use-whep-url';

/** "1h 08m" / "4m 12s" from a startedAt epoch, ticking every second while mounted. */
function UptimeValue({ startedAt }: { startedAt: number | null }): ReactElement {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!startedAt) return <>—</>;
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return <>{h}<span className="text-[15px] text-muted-foreground">h</span> {String(m).padStart(2, '0')}<span className="text-[15px] text-muted-foreground">m</span></>;
  return <>{m}<span className="text-[15px] text-muted-foreground">m</span> {String(sec % 60).padStart(2, '0')}<span className="text-[15px] text-muted-foreground">s</span></>;
}

function LiveStats({ stream }: { stream: StreamView }): ReactElement {
  const runtime = useQuery<RuntimeMap>({ queryKey: ['runtime'], queryFn: () => ({}), initialData: {}, staleTime: Infinity });
  const rt = runtime.data?.[stream.id];
  return (
    <section aria-label="Live stats" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border">
      <div className="bg-card p-4">
        <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Readers</p>
        <p className="mt-1 font-display text-2xl font-bold leading-8">{stream.readers}</p>
      </div>
      <div className="bg-card p-4">
        <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Uptime</p>
        <p className="mt-1 font-display text-2xl font-bold leading-8">
          {stream.status === 'RUNNING' || stream.status === 'WAITING' ? <UptimeValue startedAt={rt?.startedAt ?? null} /> : '—'}
        </p>
      </div>
    </section>
  );
}

/** `/streams/:id` — live WHEP preview, URL row, config summary, events log (§5.9, wireframe stream-detail.html). */
export function StreamDetailPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const { streams, isLoading } = useStreams();
  const stream = streams.find((s) => s.id === id);
  const { whepUrl, fallbackUrl } = useWhepUrl(stream ? (stream.whepPreviewPath ?? stream.path) : '');
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="aspect-video" />
        <Skeleton className="h-[320px]" />
      </div>
    );
  }

  if (!stream) {
    return (
      <EmptyState
        icon={<BrandLogo size={48} />}
        title="Stream not found"
        description="It may have been deleted."
        action={
          <Link to="/" className="text-[13px] font-medium text-primary hover:underline">
            Back to streams
          </Link>
        }
      />
    );
  }

  const detailLine =
    stream.mode === 'transcode' && stream.fps
      ? `${stream.width && stream.height ? `${stream.width}×${stream.height} · ` : ''}${stream.fps} fps · ${stream.bitrateKbps ?? '—'} kbps`
      : null;

  return (
    <>
      <StreamDetailHeader stream={stream} onEdit={() => setEditOpen(true)} onDelete={() => setDeleteOpen(true)} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Live preview" className="overflow-hidden rounded-lg border border-border bg-card">
            <StreamPreviewFrame status={stream.status} detailLine={detailLine} errorLine={stream.lastError}>
              {/* On-demand streams wake on a viewer attach — opening the detail page IS the
                  intent to watch, so the player also connects while WAITING (armed). Dashboard
                  card thumbs stay RUNNING-only so merely browsing never wakes idle streams. */}
              {whepUrl ? (
                <WhepPlayer
                  whepUrl={whepUrl}
                  fallbackUrl={fallbackUrl}
                  active={stream.status === 'RUNNING' || (stream.runOnDemand && stream.status === 'WAITING')}
                  withControls
                  streamMode={stream.mode}
                  videoCodec={stream.videoCodec}
                  whepPreviewTranscode={stream.whepPreviewTranscode}
                />
              ) : null}
            </StreamPreviewFrame>
          </section>

          <StreamUrlRow stream={stream} />
          <StreamEventsLog streamId={stream.id} />
        </div>

        <aside className="space-y-6">
          <LiveStats stream={stream} />
          <StreamConfigSummary stream={stream} onEdit={() => setEditOpen(true)} />
        </aside>
      </div>

      <StreamFormDialog open={editOpen} onOpenChange={setEditOpen} stream={stream} />
      <DeleteStreamDialog stream={stream} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </>
  );
}

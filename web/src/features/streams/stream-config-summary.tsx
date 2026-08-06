import type { ReactElement, ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useVideos } from '@/hooks/use-videos';
import type { StreamView } from '@/hooks/use-streams';
import { cn } from '@/lib/utils';

function Row({ label, children, className }: { label: string; children: ReactNode; className?: string }): ReactElement {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
      <dt className="shrink-0 font-sans text-[13px] text-muted-foreground">{label}</dt>
      <dd className={cn('min-w-0 truncate text-right font-mono text-[13px]', className)}>{children}</dd>
    </div>
  );
}

/** Muted mono placeholder for values only the external publisher knows. */
function ByPublisher(): ReactElement {
  return <span className="text-muted-foreground/60">determined by publisher</span>;
}

const AUDIO_LABELS: Record<string, string> = { copy: 'copy', aac: 'AAC transcode', none: 'none' };

/**
 * Config summary panel (detail page right column) — mono values per §2.
 * External streams show "determined by publisher" for encoding fields.
 */
export function StreamConfigSummary({ stream, onEdit }: { stream: StreamView; onEdit: () => void }): ReactElement {
  const videos = useVideos();
  const isExternal = stream.sourceType === 'external';
  const sourceVideo = videos.data?.find((v) => v.id === stream.videoId);

  return (
    <section aria-label="Configuration" className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="font-display text-[15px] font-semibold">Configuration</h2>
        <Button variant="ghost" size="sm" onClick={onEdit}>
          <Pencil className="h-3 w-3" aria-hidden />
          Edit
        </Button>
      </div>
      <dl className="divide-y divide-border">
        <Row label="Mode">
          <span
            className={cn(
              'rounded border px-1.5 text-[11px] uppercase leading-[20px]',
              isExternal
                ? 'border-chart-4/30 bg-chart-4/10 text-chart-4'
                : stream.mode === 'copy'
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'border-border bg-secondary text-muted-foreground',
            )}
          >
            {isExternal ? 'EXT' : stream.mode}
          </span>
        </Row>
        {isExternal ? (
          <>
            <Row label="Source"><span className="text-muted-foreground/60">external publisher</span></Row>
            <Row label="Publish auth">{stream.hasPublishAuth ? `user "${stream.publishUser}"` : 'open (anyone may publish)'}</Row>
            <Row label="Video codec"><ByPublisher /></Row>
            <Row label="Resolution"><ByPublisher /></Row>
            <Row label="Frame rate"><ByPublisher /></Row>
            <Row label="Bitrate"><ByPublisher /></Row>
          </>
        ) : (
          <>
            <Row label="Source" className="text-primary">{sourceVideo?.originalName ?? stream.videoId ?? '—'}</Row>
            <Row label="Video codec">{stream.mode === 'copy' ? 'source (copied)' : stream.videoCodec === 'h265' ? 'H.265' : 'H.264'}</Row>
            <Row label="Resolution">
              {stream.mode === 'copy'
                ? 'source'
                : stream.width && stream.height
                  ? `${stream.width}×${stream.height}`
                  : 'source'}
            </Row>
            <Row label="Frame rate">{stream.mode === 'copy' ? 'source' : `${stream.fps ?? '—'} fps`}</Row>
            <Row label="Bitrate">{stream.mode === 'copy' ? 'source' : `${stream.bitrateKbps ?? '—'} kbps`}</Row>
            {stream.mode === 'transcode' ? (
              <>
                <Row label="GOP size">{stream.gop ?? '—'} frames</Row>
                <Row label="Preset">{stream.preset ?? '—'}</Row>
              </>
            ) : null}
            <Row label="Audio">{AUDIO_LABELS[stream.audioMode] ?? stream.audioMode}</Row>
            <Row label="Loop" className={stream.loop ? 'text-status-running' : 'text-muted-foreground'}>
              {stream.loop ? 'on' : 'off'}
            </Row>
          </>
        )}
        <Row label="Path">/{stream.path}</Row>
      </dl>
    </section>
  );
}

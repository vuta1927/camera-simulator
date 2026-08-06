import type { ReactElement } from 'react';
import type { StreamView } from '@/hooks/use-streams';
import { formatBitrate, formatCodec, formatResolution } from '@/lib/format';
import { cn } from '@/lib/utils';

type ChipTone = 'neutral' | 'copy' | 'ext';

interface Chip {
  label: string;
  tone: ChipTone;
}

const toneClasses: Record<ChipTone, string> = {
  neutral: 'border-border bg-secondary text-muted-foreground',
  copy: 'border-primary/30 bg-primary/10 text-primary',
  ext: 'border-chart-4/30 bg-chart-4/10 text-chart-4',
};

/**
 * Chip list per §5.2/§5.11: mode chip first (`COPY` cyan tint, `TRANSCODE`
 * neutral) or violet `EXT` for external-publisher streams; then codec/res/fps/
 * bitrate; `AUTH` for protected publish paths. Max 4 visible + "+n" overflow.
 */
export function buildStreamChips(stream: StreamView): Chip[] {
  const chips: Chip[] = [];
  if (stream.sourceType === 'external') {
    chips.push({ label: 'EXT', tone: 'ext' });
  } else if (stream.mode === 'copy') {
    chips.push({ label: 'COPY', tone: 'copy' });
  } else {
    chips.push({ label: 'TRANSCODE', tone: 'neutral' });
  }

  const codec = formatCodec(stream.videoCodec);
  if (codec) chips.push({ label: codec, tone: 'neutral' });
  const res = formatResolution(stream.width, stream.height);
  if (res) chips.push({ label: res, tone: 'neutral' });
  if (stream.fps) chips.push({ label: `${stream.fps}fps`, tone: 'neutral' });
  if (stream.bitrateKbps) chips.push({ label: formatBitrate(stream.bitrateKbps), tone: 'neutral' });
  if (stream.hasPublishAuth) chips.push({ label: 'AUTH', tone: 'neutral' });
  if (stream.runOnDemand) chips.push({ label: 'ON DEMAND', tone: 'copy' });
  if (stream.whepPreviewTranscode) chips.push({ label: 'PREVIEW TX', tone: 'neutral' });
  return chips;
}

const MAX_VISIBLE = 4;

export function StreamConfigChips({ stream, className }: { stream: StreamView; className?: string }): ReactElement {
  const chips = buildStreamChips(stream);
  const visible = chips.slice(0, MAX_VISIBLE);
  const overflow = chips.length - visible.length;

  return (
    <div className={cn('flex flex-wrap gap-1.5 font-mono text-[11px]', className)}>
      {visible.map((chip) => (
        <span key={chip.label} className={cn('rounded border px-1.5 py-0.5', toneClasses[chip.tone])}>
          {chip.label}
        </span>
      ))}
      {overflow > 0 ? (
        <span className="rounded border border-border bg-secondary px-1.5 py-0.5 text-muted-foreground" title={chips.slice(MAX_VISIBLE).map((c) => c.label).join(' · ')}>
          +{overflow}
        </span>
      ) : null}
    </div>
  );
}

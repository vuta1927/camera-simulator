import { useState, type ReactElement } from 'react';
import { Film, Trash2 } from 'lucide-react';
import type { VideoDto } from '@shared/video-types';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { DeleteVideoDialog } from '@/features/videos/delete-video-dialog';
import { formatBytes, formatCodec, formatDate, formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';

const TH_CLASS = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground';

function UsageChip({ count }: { count: number }): ReactElement {
  if (count > 0) {
    return (
      <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] text-primary">
        {count} {count === 1 ? 'stream' : 'streams'}
      </span>
    );
  }
  return (
    <span className="rounded-full border border-border bg-secondary px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground/60">
      unused
    </span>
  );
}

function VideoRow({ video }: { video: VideoDto }): ReactElement {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const inUse = video.usedByStreamCount > 0;

  const deleteButton = (
    <Button
      variant="ghost"
      size="icon-sm"
      disabled={inUse}
      onClick={() => setDeleteOpen(true)}
      aria-label={
        inUse
          ? `Delete ${video.originalName} (disabled — in use by ${video.usedByStreamCount} ${video.usedByStreamCount === 1 ? 'stream' : 'streams'})`
          : `Delete ${video.originalName}`
      }
      className={cn(!inUse && 'hover:bg-destructive/10 hover:text-destructive')}
    >
      <Trash2 className="h-[15px] w-[15px]" aria-hidden />
    </Button>
  );

  return (
    <tr className="transition-colors hover:bg-accent/50">
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <Film className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{video.originalName}</p>
            <p className="font-mono text-[11px] text-muted-foreground/60">uploaded {formatDate(video.createdAt)}</p>
          </div>
        </div>
      </td>
      <td className="px-4 py-3">
        <span className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
          {formatCodec(video.videoCodec)}
        </span>
      </td>
      <td className="px-4 py-3 font-mono text-[13px]">
        {video.width}×{video.height}
      </td>
      <td className="px-4 py-3 text-right font-mono text-[13px]">{formatDuration(video.durationSec)}</td>
      <td className="px-4 py-3 text-right font-mono text-[13px]">{formatBytes(video.sizeBytes)}</td>
      <td className="px-4 py-3">
        <UsageChip count={video.usedByStreamCount} />
      </td>
      <td className="px-4 py-3 text-right">
        {inUse ? (
          <Tooltip>
            {/* span wrapper — disabled buttons swallow pointer events, tooltip needs a live trigger */}
            <TooltipTrigger asChild>
              <span tabIndex={0} className="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {deleteButton}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              In use by {video.usedByStreamCount} {video.usedByStreamCount === 1 ? 'stream' : 'streams'}
            </TooltipContent>
          </Tooltip>
        ) : (
          deleteButton
        )}
        <DeleteVideoDialog video={video} open={deleteOpen} onOpenChange={setDeleteOpen} />
      </td>
    </tr>
  );
}

/** Library table per §5.7 — filename+icon cell, mono right-aligned metrics, usage chip, protected delete. */
export function VideoTable({ videos }: { videos: VideoDto[] }): ReactElement {
  return (
    <section aria-label="Uploaded files" className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full min-w-[840px] border-collapse text-left">
        <thead>
          <tr className="border-b border-border">
            <th className={TH_CLASS}>File</th>
            <th className={TH_CLASS}>Codec</th>
            <th className={TH_CLASS}>Resolution</th>
            <th className={cn(TH_CLASS, 'text-right')}>Duration</th>
            <th className={cn(TH_CLASS, 'text-right')}>Size</th>
            <th className={TH_CLASS}>Used by</th>
            <th className={cn(TH_CLASS, 'text-right')}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {videos.map((video) => (
            <VideoRow key={video.id} video={video} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

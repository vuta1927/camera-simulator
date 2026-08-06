import { memo, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { Eye, MoreVertical, Pencil, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { CopyUrlField } from '@/features/streams/copy-url-field';
import { DeleteStreamDialog } from '@/features/streams/delete-stream-dialog';
import { StreamConfigChips } from '@/features/streams/stream-config-chips';
import { StreamFormDialog } from '@/features/streams/stream-form-dialog';
import { StreamPreviewFrame } from '@/features/streams/stream-preview-frame';
import { StreamStatusBadge } from '@/features/streams/stream-status-badge';
import { WhepPlayer } from '@/features/streams/whep-player';
import { useStartStream, useStopStream, type StreamView } from '@/hooks/use-streams';
import { useWhepUrl } from '@/hooks/use-whep-url';
import { cn } from '@/lib/utils';

function previewDetailLine(stream: StreamView): string | null {
  if (stream.width && stream.height && stream.fps) return `${stream.width}×${stream.height} · ${stream.fps} fps`;
  return null;
}

/** Primary action per state: Start (cyan) when stopped/error via retry, Stop (destructive-outline) otherwise. */
function ActionButton({ stream }: { stream: StreamView }): ReactElement {
  const start = useStartStream();
  const stop = useStopStream();

  if (stream.status === 'STOPPED') {
    return (
      <Button size="sm" onClick={() => start.mutate(stream)} disabled={start.isPending}>
        <Play className="h-3 w-3 fill-current" aria-hidden />
        Start
      </Button>
    );
  }
  if (stream.status === 'ERROR') {
    return (
      <Button size="sm" variant="secondary" onClick={() => start.mutate(stream)} disabled={start.isPending}>
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
        Retry
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      variant="destructive-outline"
      onClick={() => stop.mutate(stream)}
      disabled={stop.isPending || stream.status === 'STARTING'}
    >
      <Square className="h-2.5 w-2.5 fill-current" aria-hidden />
      Stop
    </Button>
  );
}

interface StreamCardProps {
  stream: StreamView;
  /** Live WHEP thumb in the preview strip — capped grid-wide (max 4) to protect CPU. */
  liveThumb?: boolean;
}

/** Stream card per §5.2: preview → header → URL → chips → footer. Preview/header link to detail. */
export const StreamCard = memo(function StreamCard({ stream, liveThumb }: StreamCardProps): ReactElement {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const { whepUrl, fallbackUrl } = useWhepUrl(stream.whepPreviewPath ?? stream.path);
  const isExternalWaiting = stream.sourceType === 'external' && stream.status === 'WAITING';

  return (
    <article
      className={cn(
        'card-hover overflow-hidden rounded-lg border bg-card',
        stream.status === 'ERROR' ? 'border-status-error/40' : 'border-border',
      )}
    >
      <Link
        to={`/streams/${stream.id}`}
        aria-label={`${stream.name}, ${stream.status.toLowerCase()} — open details`}
        className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <StreamPreviewFrame status={stream.status} detailLine={previewDetailLine(stream)} errorLine={stream.lastError}>
          {liveThumb && whepUrl ? (
            <WhepPlayer whepUrl={whepUrl} fallbackUrl={fallbackUrl} active={stream.status === 'RUNNING'} streamMode={stream.mode} videoCodec={stream.videoCodec} whepPreviewTranscode={stream.whepPreviewTranscode} />
          ) : null}
        </StreamPreviewFrame>
      </Link>
      <div className="p-4">
        <div className="flex items-center justify-between gap-3">
          <Link
            to={`/streams/${stream.id}`}
            className="min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <h2 className="truncate font-display text-base font-semibold">{stream.name}</h2>
          </Link>
          <StreamStatusBadge status={stream.status} />
        </div>

        {/* For WAITING external streams this is the publish URL the user copies into their encoder. */}
        <CopyUrlField
          url={stream.rtspUrl}
          copyLabel={isExternalWaiting ? 'Copy publish URL' : 'Copy RTSP URL'}
          className="mt-3"
        />

        <StreamConfigChips stream={stream} className="mt-3" />

        <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
          <span
            className={cn('flex items-center gap-1.5', stream.readers > 0 ? 'text-muted-foreground' : 'text-muted-foreground/50')}
            title="Connected readers"
          >
            <Eye className="h-[15px] w-[15px]" aria-hidden />
            <span className="font-mono text-xs">{stream.readers}</span>
            <span className="sr-only">connected readers</span>
          </span>
          <div className="flex items-center gap-2">
            <ActionButton stream={stream} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${stream.name}`}>
                  <MoreVertical className="h-[15px] w-[15px]" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDeleteOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
      <DeleteStreamDialog stream={stream} open={deleteOpen} onOpenChange={setDeleteOpen} />
      <StreamFormDialog stream={stream} open={editOpen} onOpenChange={setEditOpen} />
    </article>
  );
});

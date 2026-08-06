import { type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, MoreVertical, Pencil, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { StreamStatusBadge } from '@/features/streams/stream-status-badge';
import { useRestartStream, useStartStream, useStopStream, type StreamView } from '@/hooks/use-streams';

interface StreamDetailHeaderProps {
  stream: StreamView;
  onEdit: () => void;
  onDelete: () => void;
}

/** Detail page breadcrumb + title row: name, status badge, EXT/AUTH chips, Start/Stop/Restart/Edit/Delete. */
export function StreamDetailHeader({ stream, onEdit, onDelete }: StreamDetailHeaderProps): ReactElement {
  const start = useStartStream();
  const stop = useStopStream();
  const restart = useRestartStream();
  const stopped = stream.status === 'STOPPED';
  const canStop = !stopped && stream.status !== 'ERROR';

  return (
    <>
      <nav className="mb-4 flex items-center gap-2 text-[13px] text-muted-foreground" aria-label="Breadcrumb">
        <Link to="/" className="rounded transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Streams
        </Link>
        <ChevronRight className="h-3 w-3" aria-hidden />
        <span className="font-mono text-xs text-foreground">{stream.path}</span>
      </nav>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-[28px] font-bold leading-[34px] tracking-tight">{stream.name}</h1>
        <StreamStatusBadge status={stream.status} />
        {stream.sourceType === 'external' ? (
          <span className="rounded border border-chart-4/30 bg-chart-4/10 px-1.5 py-0.5 font-mono text-[11px] text-chart-4">EXT</span>
        ) : null}
        {stream.hasPublishAuth ? (
          <span className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">AUTH</span>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          {stopped || stream.status === 'ERROR' ? (
            <Button onClick={() => start.mutate(stream)} disabled={start.isPending}>
              <Play className="h-3 w-3 fill-current" aria-hidden />
              {stream.status === 'ERROR' ? 'Retry' : 'Start'}
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => restart.mutate(stream)} disabled={restart.isPending}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Restart
            </Button>
          )}
          {canStop ? (
            <Button variant="destructive-outline" onClick={() => stop.mutate(stream)} disabled={stop.isPending || stream.status === 'STARTING'}>
              <Square className="h-2.5 w-2.5 fill-current" aria-hidden />
              Stop
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More actions for ${stream.name}`}>
                <MoreVertical className="h-4 w-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil className="h-3.5 w-3.5" aria-hidden />
                Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={onDelete}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </>
  );
}

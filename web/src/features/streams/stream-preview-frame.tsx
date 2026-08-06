import type { ReactElement, ReactNode } from 'react';
import { AlertTriangle, CameraOff, RadioTower } from 'lucide-react';
import type { StreamStatus } from '@shared/stream-types';
import { cn } from '@/lib/utils';

/** 2px cyan L-shaped viewfinder corner brackets, 12px legs, 8px inset (§5.2). Dashed while WAITING. */
function ViewfinderBrackets({ dashed }: { dashed?: boolean }): ReactElement {
  const base = dashed ? 'border-dashed border-primary/30' : 'border-primary/50';
  return (
    <>
      <span className={cn('absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2', base)} aria-hidden />
      <span className={cn('absolute right-2 top-2 h-3 w-3 border-r-2 border-t-2', base)} aria-hidden />
      <span className={cn('absolute bottom-2 left-2 h-3 w-3 border-b-2 border-l-2', base)} aria-hidden />
      <span className={cn('absolute bottom-2 right-2 h-3 w-3 border-b-2 border-r-2', base)} aria-hidden />
    </>
  );
}

interface StreamPreviewFrameProps {
  status: StreamStatus;
  /** Mono footer line, e.g. "1920×1080 · 30 fps". */
  detailLine?: string | null;
  /** Short error hint shown in the ERROR state, e.g. "ffmpeg exit code 1". */
  errorLine?: string | null;
  /** Phase 05 injects the WHEP player here for RUNNING streams. */
  children?: ReactNode;
  className?: string;
}

/**
 * 16:9 preview strip (§5.2 slot 1). State slots: running (brackets + LIVE
 * badge), stopped (camera-off), error (red tint + warning), starting
 * (blinking initializing…), waiting (hollow broadcast + awaiting publisher…).
 */
export function StreamPreviewFrame({ status, detailLine, errorLine, children, className }: StreamPreviewFrameProps): ReactElement {
  return (
    <div
      className={cn(
        'relative flex aspect-video items-center justify-center overflow-hidden',
        status === 'ERROR' ? 'bg-status-error/5' : 'bg-muted',
        status === 'RUNNING' && 'bg-gradient-to-br from-card to-background',
        className,
      )}
      aria-label={`Stream preview — ${status.toLowerCase()}`}
    >
      {status === 'RUNNING' && (
        <>
          <ViewfinderBrackets />
          {children}
          <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-background/70 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse-ring-cyan" aria-hidden />
            Live
          </span>
          {detailLine ? <span className="absolute bottom-3 left-3 font-mono text-[11px] text-muted-foreground">{detailLine}</span> : null}
        </>
      )}
      {status === 'STOPPED' && <CameraOff className="h-9 w-9 text-muted-foreground/50" aria-hidden />}
      {status === 'STARTING' && (
        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-status-starting animate-blink">initializing…</span>
      )}
      {status === 'WAITING' && (
        <>
          <ViewfinderBrackets dashed />
          <div className="flex flex-col items-center gap-2">
            <RadioTower className="h-7 w-7 text-primary/60" aria-hidden />
            <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-primary animate-blink-slow">
              awaiting publisher…
            </span>
          </div>
        </>
      )}
      {status === 'ERROR' && (
        <div className="flex flex-col items-center gap-2">
          <AlertTriangle className="h-7 w-7 text-status-error" aria-hidden />
          {errorLine ? (
            <span className="max-w-full truncate px-4 font-mono text-[11px] uppercase tracking-wider text-status-error">{errorLine}</span>
          ) : null}
        </div>
      )}
    </div>
  );
}

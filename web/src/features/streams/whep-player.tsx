import { useCallback, useRef, useState, type ReactElement } from 'react';
import { Loader2, Maximize2, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { StreamMode, VideoCodec } from '@shared/stream-types';
import { useWhepSession } from '@/features/streams/use-whep-session';
import { whepPlayerHint } from '@/features/streams/whep-player-hints';
import { cn } from '@/lib/utils';

interface WhepPlayerProps {
  /** Direct MediaMTX WHEP endpoint, e.g. http://host:8889/path/whep. */
  whepUrl: string;
  /** Same-origin proxy endpoint tried when the direct URL fails on network/CORS. */
  fallbackUrl?: string;
  /** false tears the peer connection down immediately (status left RUNNING). */
  active: boolean;
  /** Renders the mute/fullscreen control bar (detail page); card thumbs omit it. */
  withControls?: boolean;
  /** Stream config feeding the failure-hint module (whep-player-hints.ts). */
  streamMode?: StreamMode;
  videoCodec?: VideoCodec | null;
  whepPreviewTranscode?: boolean;
  className?: string;
}

/**
 * WHEP WebRTC player — render + states only; the negotiation lifecycle lives
 * in `use-whep-session.ts` and failure hints in `whep-player-hints.ts`
 * (phase-04 extraction). Adds `unsupported` (no RTCPeerConnection) and a
 * click-to-play overlay for rejected autoplay.
 */
export function WhepPlayer({ whepUrl, fallbackUrl, active, withControls, streamMode, videoCodec, whepPreviewTranscode, className }: WhepPlayerProps): ReactElement {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [needsUserPlay, setNeedsUserPlay] = useState(false);
  const { state, failureKind, markPlaying, retry } = useWhepSession(videoRef, { whepUrl, fallbackUrl, active });

  const handlePlaying = useCallback(() => {
    setNeedsUserPlay(false);
    markPlaying();
  }, [markPlaying]);

  // Autoplay rejection (browser policy) → explicit click-to-play instead of a silent stall.
  const handleCanPlay = useCallback(() => {
    videoRef.current?.play().catch(() => setNeedsUserPlay(true));
  }, []);

  const userPlay = useCallback(() => {
    videoRef.current?.play().then(() => setNeedsUserPlay(false)).catch(() => setNeedsUserPlay(true));
  }, []);

  const hint = whepPlayerHint({ failureKind: state === 'error' || state === 'unsupported' ? failureKind : null, streamMode, videoCodec, whepPreviewTranscode });

  return (
    <div className={cn('absolute inset-0', className)}>
      <video
        ref={videoRef}
        muted={muted}
        autoPlay
        playsInline
        onPlaying={handlePlaying}
        onCanPlay={handleCanPlay}
        aria-label={`Live WebRTC preview — ${state === 'playing' ? 'playing' : state}`}
        className={cn('h-full w-full object-contain', state === 'playing' ? 'opacity-100' : 'opacity-0')}
      />
      {state === 'connecting' ? (
        <span className="absolute inset-0 flex items-center justify-center gap-2 font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          connecting…
        </span>
      ) : null}
      {state === 'no-signal' ? (
        <span className="absolute inset-0 flex items-center justify-center font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground animate-blink-slow">
          no signal…
        </span>
      ) : null}
      {state === 'unsupported' || state === 'error' ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
          <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-status-error">
            {state === 'unsupported' ? 'webrtc unavailable' : 'preview unavailable'}
          </span>
          {hint ? (
            <span className="max-w-xs font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{hint}</span>
          ) : null}
          {state === 'error' ? (
            <button
              type="button"
              onClick={retry}
              className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="h-3 w-3" aria-hidden />
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
      {needsUserPlay && state !== 'error' && state !== 'unsupported' ? (
        <button
          type="button"
          onClick={userPlay}
          aria-label="Start playback"
          className="absolute inset-0 flex items-center justify-center bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Play className="ml-0.5 h-5 w-5" aria-hidden />
          </span>
        </button>
      ) : null}
      {withControls && state === 'playing' ? (
        <div className="absolute bottom-2 right-2 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute preview' : 'Mute preview'}
            className="rounded-md bg-background/70 p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" aria-hidden /> : <Volume2 className="h-3.5 w-3.5" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={() => void videoRef.current?.requestFullscreen().catch(() => undefined)}
            aria-label="Fullscreen preview"
            className="rounded-md bg-background/70 p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}

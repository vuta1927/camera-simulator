import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Loader2, Maximize2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { StreamMode } from '@shared/stream-types';
import { deleteWhepSession, startWhepSession, WhepError, type WhepFailureKind } from '@/lib/whep-client';
import { cn } from '@/lib/utils';

type PlayerState = 'idle' | 'connecting' | 'playing' | 'no-signal' | 'error';

const RETRY_DELAY_MS = 2000;
const MAX_ATTEMPTS = 3;

interface WhepPlayerProps {
  /** Direct MediaMTX WHEP endpoint, e.g. http://host:8889/path/whep. */
  whepUrl: string;
  /** Same-origin proxy endpoint tried when the direct URL fails on network/CORS. */
  fallbackUrl?: string;
  /** false tears the peer connection down immediately (status left RUNNING). */
  active: boolean;
  /** Renders the mute/fullscreen control bar (detail page); card thumbs omit it. */
  withControls?: boolean;
  /** Copy-mode sources with B-frames can fail WebRTC preview even though RTSP playback works fine — surfaced as a hint on error. */
  streamMode?: StreamMode;
  className?: string;
}

/**
 * WHEP WebRTC player. States: connecting → playing / no-signal / error (with
 * retry). Strict teardown: every attempt closes its RTCPeerConnection, aborts
 * in-flight POSTs and DELETEs the session resource — nothing leaks across
 * retries or route changes.
 */
export function WhepPlayer({ whepUrl, fallbackUrl, active, withControls, streamMode, className }: WhepPlayerProps): ReactElement {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<PlayerState>('idle');
  const [muted, setMuted] = useState(true);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (!active) {
      setState('idle');
      return;
    }

    let cancelled = false;
    let pc: RTCPeerConnection | null = null;
    let resourceUrl: string | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    const abort = new AbortController();

    const teardownPeer = (): void => {
      if (resourceUrl) deleteWhepSession(resourceUrl);
      resourceUrl = null;
      pc?.close();
      pc = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const scheduleRetry = (kind: WhepFailureKind): void => {
      teardownPeer();
      attempt += 1;
      if (attempt >= MAX_ATTEMPTS) {
        setState(kind === 'no-signal' ? 'no-signal' : 'error');
        return;
      }
      setState(kind === 'no-signal' ? 'no-signal' : 'connecting');
      retryTimer = setTimeout(() => void connect(whepUrl, false), RETRY_DELAY_MS * attempt);
    };

    const connect = async (url: string, isFallback: boolean): Promise<void> => {
      if (cancelled) return;
      setState('connecting');
      pc = new RTCPeerConnection();
      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (videoRef.current && stream && videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
        }
      };
      pc.onconnectionstatechange = () => {
        if (cancelled || !pc) return;
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') scheduleRetry('network');
      };
      try {
        resourceUrl = await startWhepSession(url, pc, abort.signal);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof WhepError) {
          // CORS/network on the direct URL → one shot at the same-origin proxy.
          if (err.kind === 'network' && !isFallback && fallbackUrl) {
            teardownPeer();
            void connect(fallbackUrl, true);
            return;
          }
          scheduleRetry(err.kind);
          return;
        }
        scheduleRetry('http');
      }
    };

    void connect(whepUrl, false);

    return () => {
      cancelled = true;
      abort.abort();
      if (retryTimer) clearTimeout(retryTimer);
      teardownPeer();
    };
  }, [active, whepUrl, fallbackUrl, retryNonce]);

  const handlePlaying = useCallback(() => setState('playing'), []);
  const retry = useCallback(() => setRetryNonce((n) => n + 1), []);

  return (
    <div className={cn('absolute inset-0', className)}>
      <video
        ref={videoRef}
        muted={muted}
        autoPlay
        playsInline
        onPlaying={handlePlaying}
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
      {state === 'error' ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
          <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-status-error">preview unavailable</span>
          {streamMode === 'copy' ? (
            <span className="max-w-xs font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              Sources with B-frames may not preview over WebRTC — use transcode mode for preview, RTSP playback unaffected.
            </span>
          ) : null}
          <button
            type="button"
            onClick={retry}
            className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            Retry
          </button>
        </div>
      ) : null}
      {withControls && state === 'playing' ? (
        <div className="absolute bottom-2 right-2 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute preview' : 'Mute preview'}
            className="rounded-md bg-black/50 p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" aria-hidden /> : <Volume2 className="h-3.5 w-3.5" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={() => void videoRef.current?.requestFullscreen().catch(() => undefined)}
            aria-label="Fullscreen preview"
            className="rounded-md bg-black/50 p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}

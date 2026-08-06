import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { deleteWhepSession, startWhepSession, WhepError, type WhepFailureKind } from '@/lib/whep-client';

export type WhepSessionState = 'idle' | 'connecting' | 'playing' | 'no-signal' | 'error' | 'unsupported';

const RETRY_DELAY_MS = 2000;
const MAX_ATTEMPTS = 3;

export interface WhepSession {
  state: WhepSessionState;
  /** Last failure kind — feeds the pure hint module. */
  failureKind: WhepFailureKind | null;
  /** Marks the session as actually rendering frames (wire to <video onPlaying>). */
  markPlaying: () => void;
  /** Full reconnect from scratch (Retry button). */
  retry: () => void;
}

/**
 * WHEP negotiation lifecycle, extracted from whep-player.tsx (phase 04).
 * Teardown contract preserved verbatim: every attempt closes its
 * RTCPeerConnection, aborts in-flight POSTs and DELETEs the session resource.
 *
 * Hardening over the original:
 * - `RTCPeerConnection` feature detection → `unsupported`, no retry loop.
 * - Once the same-origin proxy fallback succeeds, later retries REUSE it
 *   (`lastGoodUrlRef`) — previously every retry went back to the direct URL
 *   and burned an attempt re-discovering the same CORS failure.
 */
export function useWhepSession(
  videoRef: RefObject<HTMLVideoElement | null>,
  { whepUrl, fallbackUrl, active }: { whepUrl: string; fallbackUrl?: string; active: boolean },
): WhepSession {
  const [state, setState] = useState<WhepSessionState>('idle');
  const [failureKind, setFailureKind] = useState<WhepFailureKind | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const lastGoodUrlRef = useRef<string | null>(null);

  // A changed target URL (e.g. preview transcode toggled on a running stream)
  // invalidates the remembered fallback — it belongs to the OLD path (M2).
  const prevUrlRef = useRef(whepUrl);
  if (prevUrlRef.current !== whepUrl) {
    prevUrlRef.current = whepUrl;
    lastGoodUrlRef.current = null;
  }

  useEffect(() => {
    if (!active) {
      setState('idle');
      setFailureKind(null);
      return;
    }
    if (typeof RTCPeerConnection === 'undefined') {
      setState('unsupported');
      setFailureKind('unsupported');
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
      setFailureKind(kind);
      attempt += 1;
      if (attempt >= MAX_ATTEMPTS) {
        setState(kind === 'no-signal' ? 'no-signal' : 'error');
        return;
      }
      setState(kind === 'no-signal' ? 'no-signal' : 'connecting');
      retryTimer = setTimeout(() => void connect(lastGoodUrlRef.current ?? whepUrl, lastGoodUrlRef.current === fallbackUrl), RETRY_DELAY_MS * attempt);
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
        lastGoodUrlRef.current = url; // handshake accepted — future retries start here
        setFailureKind(null);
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

    void connect(lastGoodUrlRef.current ?? whepUrl, lastGoodUrlRef.current === fallbackUrl);

    return () => {
      cancelled = true;
      abort.abort();
      if (retryTimer) clearTimeout(retryTimer);
      teardownPeer();
    };
  }, [active, whepUrl, fallbackUrl, retryNonce, videoRef]);

  const markPlaying = useCallback(() => setState('playing'), []);
  const retry = useCallback(() => {
    lastGoodUrlRef.current = null;
    setRetryNonce((n) => n + 1);
  }, []);

  return { state, failureKind, markPlaying, retry };
}

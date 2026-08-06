import type { SseMessage } from '@shared/sse-types';

export type SseConnectionStatus = 'connected' | 'reconnecting';

export interface SseClientHandlers {
  onMessage: (msg: SseMessage) => void;
  onStatusChange: (status: SseConnectionStatus) => void;
}

/**
 * The server heartbeats every 15s (see server/src/events/sse-routes.ts).
 * Any message resets the watchdog; after ~2 missed heartbeats we assume the
 * socket is dead-but-open (e.g. network drop) and force a reconnect.
 */
const WATCHDOG_MS = 35_000;
const RETRY_MIN_MS = 2_000;
const RETRY_MAX_MS = 15_000;

/**
 * Thin EventSource wrapper: JSON-parses `SseMessage`s, reports connection
 * status for the header LIVE indicator, and runs a heartbeat watchdog so the
 * UI never shows stale RUNNING state after a silent disconnect. EventSource
 * itself handles retry backoff on `onerror`.
 */
export class SseClient {
  private source: EventSource | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = RETRY_MIN_MS;
  private closed = false;

  constructor(private readonly handlers: SseClientHandlers) {}

  connect(): void {
    this.closed = false;
    this.open();
  }

  close(): void {
    this.closed = true;
    this.clearWatchdog();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.source?.close();
    this.source = null;
  }

  private open(): void {
    if (this.closed) return;
    this.source?.close();
    const source = new EventSource('/api/events');
    this.source = source;
    // Arm the watchdog immediately: even a connect attempt that never opens
    // gets recycled instead of hanging forever.
    this.resetWatchdog();

    source.onopen = () => {
      this.retryDelay = RETRY_MIN_MS;
      this.handlers.onStatusChange('connected');
      this.resetWatchdog();
    };

    source.onmessage = (event: MessageEvent<string>) => {
      this.resetWatchdog();
      this.handlers.onStatusChange('connected');
      try {
        this.handlers.onMessage(JSON.parse(event.data) as SseMessage);
      } catch {
        // Malformed frame — ignore, next message will resync.
      }
    };

    source.onerror = () => {
      this.handlers.onStatusChange('reconnecting');
      // While CONNECTING the browser retries by itself. Once CLOSED (e.g.
      // connection refused after a server restart) it never retries — we
      // must reopen ourselves, with capped exponential backoff.
      if (source.readyState === EventSource.CLOSED) {
        this.scheduleRetry();
      }
    };
  }

  private scheduleRetry(): void {
    if (this.closed || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, RETRY_MAX_MS);
  }

  private resetWatchdog(): void {
    this.clearWatchdog();
    this.watchdog = setTimeout(() => {
      // Stuck-open socket: force a brand new EventSource.
      this.handlers.onStatusChange('reconnecting');
      this.open();
    }, WATCHDOG_MS);
  }

  private clearWatchdog(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
  }
}

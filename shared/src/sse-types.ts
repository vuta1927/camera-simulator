import type { RuntimeDto } from './stream-types';

/** Log level for stream event entries (matches `stream_events.level`). */
export type StreamEventLevel = 'info' | 'warn' | 'error' | 'ok';

export interface StreamEventPayload {
  streamId: string;
  ts: number;
  level: StreamEventLevel;
  message: string;
}

/**
 * Discriminated union of every message pushed over `GET /api/events` (SSE).
 * `snapshot` is sent once on connect; `stream-state` on any derived-status
 * diff; `stream-event` mirrors the persisted event log in real time;
 * `system` reflects MediaMTX control-API reachability; `heartbeat` is a
 * periodic keep-alive (also usable by clients to detect a stalled connection).
 */
export type SseMessage =
  | { type: 'snapshot'; streams: RuntimeDto[] }
  | { type: 'stream-state'; stream: RuntimeDto }
  | ({ type: 'stream-event' } & StreamEventPayload)
  | { type: 'system'; mediamtx: 'up' | 'down' }
  | { type: 'heartbeat'; ts: number };

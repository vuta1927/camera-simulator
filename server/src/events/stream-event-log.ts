import { desc, eq, inArray } from 'drizzle-orm';
import type { StreamEventLevel, StreamEventPayload } from '@shared/sse-types';
import { db } from '../db/client';
import { streamEvents } from '../db/schema';
import { eventBus } from './event-bus';

const RING_SIZE = 500;

/** Per-stream in-memory ring buffer — fast path for `recent()` without hitting SQLite on every page load. */
const rings = new Map<string, StreamEventPayload[]>();

/** Appends a lifecycle/error event: ring buffer + DB row + `stream-event` bus emission. */
export function append(streamId: string, level: StreamEventLevel, message: string): void {
  const payload: StreamEventPayload = { streamId, ts: Date.now(), level, message };

  const ring = rings.get(streamId) ?? [];
  ring.push(payload);
  if (ring.length > RING_SIZE) ring.shift();
  rings.set(streamId, ring);

  db.insert(streamEvents).values(payload).run();
  prune(streamId);

  eventBus.emit('stream-event', payload);
}

/** Returns the most recent `limit` events for a stream, newest last. Ring buffer first, DB fallback. */
export function recent(streamId: string, limit = 200): StreamEventPayload[] {
  const ring = rings.get(streamId);
  if (ring && ring.length > 0) return ring.slice(-limit);

  const rows = db
    .select()
    .from(streamEvents)
    .where(eq(streamEvents.streamId, streamId))
    .orderBy(desc(streamEvents.ts))
    .limit(limit)
    .all();
  return rows.reverse().map((r) => ({ streamId: r.streamId, ts: r.ts, level: r.level, message: r.message }));
}

/** Keeps at most `RING_SIZE` DB rows per stream, deleting the oldest overflow. */
function prune(streamId: string): void {
  const rows = db
    .select({ id: streamEvents.id })
    .from(streamEvents)
    .where(eq(streamEvents.streamId, streamId))
    .orderBy(desc(streamEvents.ts))
    .all();
  if (rows.length <= RING_SIZE) return;

  const staleIds = rows.slice(RING_SIZE).map((r) => r.id);
  db.delete(streamEvents).where(inArray(streamEvents.id, staleIds)).run();
}

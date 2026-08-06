import type { FastifyInstance } from 'fastify';
import type { SseMessage, StreamEventPayload } from '@shared/sse-types';
import type { RuntimeDto } from '@shared/stream-types';
import { db } from '../db/client';
import { streams } from '../db/schema';
import { logger } from '../utils/logger';
import { getRuntime, toRuntimeDto } from '../streams/stream-runtime-registry';
import { eventBus } from './event-bus';

const log = logger.child('[sse]');
const HEARTBEAT_MS = 15000;

/** `GET /api/events` — SSE stream: snapshot on connect, then live `stream-state`/`stream-event`/`system`/`heartbeat`. */
export async function sseRoutes(app: FastifyInstance): Promise<void> {
  app.get('/events', (request, reply) => {
    // Take over the raw response — Fastify must not try to serialize/end it itself.
    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    request.raw.socket?.setNoDelay(true);

    // Guards both a client that disconnected before the snapshot query
    // resolved (write-after-close) and any write that races the 'close'
    // handler's cleanup below.
    function send(msg: SseMessage): void {
      if (reply.raw.writableEnded || reply.raw.destroyed) return;
      reply.raw.write(`data: ${JSON.stringify(msg)}\n\n`);
    }

    // Explicit catch: an unhandled rejection here (e.g. the DB query
    // throwing) previously reached the process-wide `uncaughtException`
    // handler and took the *entire server* down over one client's SSE
    // snapshot (review finding M2). A failed snapshot just means that one
    // connection never gets its initial state — log and let the connection
    // continue receiving live events.
    void (async () => {
      try {
        const rows = await db.select().from(streams);
        const now = Date.now();
        const snapshot: RuntimeDto[] = rows.map((row) =>
          toRuntimeDto(row.id, getRuntime(row.id), { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop, runOnDemand: row.runOnDemand }, now),
        );
        send({ type: 'snapshot', streams: snapshot });
      } catch (err) {
        log.error(`failed to build SSE snapshot: ${String(err)}`);
      }
    })();

    const onStreamState = (runtime: RuntimeDto): void => send({ type: 'stream-state', stream: runtime });
    const onStreamEvent = (payload: StreamEventPayload): void => send({ type: 'stream-event', ...payload });
    const onSystem = (payload: { mediamtx: 'up' | 'down' }): void => send({ type: 'system', mediamtx: payload.mediamtx });

    eventBus.on('stream-state', onStreamState);
    eventBus.on('stream-event', onStreamEvent);
    eventBus.on('system', onSystem);

    const heartbeat = setInterval(() => send({ type: 'heartbeat', ts: Date.now() }), HEARTBEAT_MS);

    request.raw.on('close', () => {
      clearInterval(heartbeat);
      eventBus.off('stream-state', onStreamState);
      eventBus.off('stream-event', onStreamEvent);
      eventBus.off('system', onSystem);
    });
  });
}

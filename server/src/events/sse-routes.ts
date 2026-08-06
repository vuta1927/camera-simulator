import type { FastifyInstance } from 'fastify';
import type { SseMessage, StreamEventPayload } from '@shared/sse-types';
import type { RuntimeDto } from '@shared/stream-types';
import { db } from '../db/client';
import { streams } from '../db/schema';
import { getRuntime, toRuntimeDto } from '../streams/stream-runtime-registry';
import { eventBus } from './event-bus';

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

    function send(msg: SseMessage): void {
      reply.raw.write(`data: ${JSON.stringify(msg)}\n\n`);
    }

    void (async () => {
      const rows = await db.select().from(streams);
      const now = Date.now();
      const snapshot: RuntimeDto[] = rows.map((row) =>
        toRuntimeDto(row.id, getRuntime(row.id), { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop }, now),
      );
      send({ type: 'snapshot', streams: snapshot });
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

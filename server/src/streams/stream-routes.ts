import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PatchStreamResult, StreamActionResult, StreamDto } from '@shared/stream-types';
import type { StreamEventPayload } from '@shared/sse-types';
import { recent } from '../events/stream-event-log';
import { restartStream, startStream, stopStream } from './stream-actions';
import { createStream, deleteStream, getStreamById, listStreams, updateStream } from './stream-service';

const idParamSchema = z.object({ id: z.string().min(1) });
const eventsQuerySchema = z.object({ limit: z.coerce.number().int().positive().max(500).optional() });

/** `/api/streams*` — CRUD, start/stop/restart actions, and the per-stream event backfill endpoint. */
export async function streamRoutes(app: FastifyInstance): Promise<void> {
  app.get('/streams', async (): Promise<StreamDto[]> => listStreams());

  app.get('/streams/:id', async (request): Promise<StreamDto> => {
    const { id } = idParamSchema.parse(request.params);
    return getStreamById(id);
  });

  app.post('/streams', async (request, reply): Promise<StreamDto> => {
    const dto = await createStream(request.body);
    reply.status(201);
    return dto;
  });

  // 200 even when the post-patch auto-restart fails — see PatchStreamResult
  // doc / stream-service.ts updateStream doc (review finding R2).
  app.patch('/streams/:id', async (request): Promise<PatchStreamResult> => {
    const { id } = idParamSchema.parse(request.params);
    return updateStream(id, request.body);
  });

  app.delete('/streams/:id', async (request, reply): Promise<void> => {
    const { id } = idParamSchema.parse(request.params);
    await deleteStream(id);
    reply.status(204);
  });

  app.post('/streams/:id/start', async (request, reply): Promise<StreamActionResult> => {
    const { id } = idParamSchema.parse(request.params);
    const result = await startStream(id);
    reply.status(202);
    return result;
  });

  app.post('/streams/:id/stop', async (request, reply): Promise<StreamActionResult> => {
    const { id } = idParamSchema.parse(request.params);
    const result = await stopStream(id);
    reply.status(202);
    return result;
  });

  app.post('/streams/:id/restart', async (request, reply): Promise<StreamActionResult> => {
    const { id } = idParamSchema.parse(request.params);
    const result = await restartStream(id);
    reply.status(202);
    return result;
  });

  app.get('/streams/:id/events', async (request): Promise<StreamEventPayload[]> => {
    const { id } = idParamSchema.parse(request.params);
    const { limit } = eventsQuerySchema.parse(request.query);
    return recent(id, limit ?? 200);
  });
}

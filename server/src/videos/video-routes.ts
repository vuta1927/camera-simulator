import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { VideoDto } from '@shared/video-types';
import { handleVideoUpload } from './upload-handler';
import { getVideoById, listVideos, removeVideo } from './video-service';

const idParamSchema = z.object({ id: z.string().min(1) });

/** `POST/GET/DELETE /api/videos` — upload, list, fetch and delete library videos. */
export async function videoRoutes(app: FastifyInstance): Promise<void> {
  app.post('/videos', async (request, reply): Promise<VideoDto> => {
    const dto = await handleVideoUpload(request);
    reply.status(201);
    return dto;
  });

  app.get('/videos', async (): Promise<VideoDto[]> => {
    return listVideos();
  });

  app.get('/videos/:id', async (request): Promise<VideoDto> => {
    const { id } = idParamSchema.parse(request.params);
    return getVideoById(id);
  });

  app.delete('/videos/:id', async (request, reply): Promise<void> => {
    const { id } = idParamSchema.parse(request.params);
    await removeVideo(id);
    reply.status(204);
  });
}

import path from 'node:path';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { ApiErrorResponse } from '@shared/api-types';
import { env } from './config/env';
import { sseRoutes } from './events/sse-routes';
import type { MediamtxSupervisor } from './mediamtx/process-supervisor';
import { streamRoutes } from './streams/stream-routes';
import { systemRoutes } from './system/system-routes';
import { AppError } from './utils/http-errors';
import { videoRoutes } from './videos/video-routes';
import { whepProxyPlugin } from './whep/whep-proxy-plugin';

export interface AppDeps {
  mediamtx: MediamtxSupervisor;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

/** Builds the Fastify instance: logging, error handling, static SPA serving, and API routes. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'test' ? 'silent' : 'info',
    },
  });

  app.decorate('deps', deps);

  app.setErrorHandler((error: FastifyError | AppError | ZodError, _request, reply) => {
    if (error instanceof ZodError) {
      const body: ApiErrorResponse = {
        error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: error.issues },
      };
      reply.status(400).send(body);
      return;
    }

    const statusCode = error instanceof AppError ? error.statusCode : (error.statusCode ?? 500);
    const details = error instanceof AppError ? error.details : undefined;
    const body: ApiErrorResponse = {
      error: {
        code: error.code ?? 'INTERNAL_ERROR',
        message: statusCode >= 500 ? 'Internal server error' : error.message,
        ...(details !== undefined ? { details } : {}),
      },
    };
    if (statusCode >= 500) app.log.error(error);
    reply.status(statusCode).send(body);
  });

  await app.register(multipart, {
    limits: {
      fileSize: env.MAX_UPLOAD_BYTES,
      files: 1,
    },
  });

  await app.register(systemRoutes, { prefix: '/api' });
  await app.register(videoRoutes, { prefix: '/api' });
  await app.register(streamRoutes, { prefix: '/api' });
  await app.register(sseRoutes, { prefix: '/api' });
  if (env.WHEP_PROXY === '1') await app.register(whepProxyPlugin);

  const isProduction = env.NODE_ENV === 'production';
  if (isProduction) {
    const webDist = path.resolve(env.repoRoot, 'web', 'dist');
    await app.register(fastifyStatic, { root: webDist });
  }

  // Single handler covers both modes: API 404s always return JSON; non-API
  // requests fall back to the built SPA's index.html in production (client
  // routing) or a plain 404 in dev (Vite serves the SPA itself on :5173).
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      const body: ApiErrorResponse = { error: { code: 'NOT_FOUND', message: 'Not found' } };
      reply.status(404).send(body);
      return;
    }
    if (isProduction) {
      reply.sendFile('index.html');
      return;
    }
    reply.status(404).send('Not found');
  });

  return app;
}

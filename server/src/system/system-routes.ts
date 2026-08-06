import type { FastifyInstance } from 'fastify';
import type { HealthResponse, SystemInfoResponse } from '@shared/api-types';
import { env } from '../config/env';
import { verifyBinaries } from '../media/ffmpeg-binaries';

/** `GET /api/health` and `GET /api/system` — no auth, used for liveness checks and client bootstrap. */
export async function systemRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (): Promise<HealthResponse> => {
    const { mediamtx } = app.deps;
    const ffmpeg = verifyBinaries().ffmpeg;

    return {
      ok: mediamtx.isRunning() && ffmpeg.ok,
      mediamtx: {
        running: mediamtx.isRunning(),
        version: mediamtx.version(),
        degraded: mediamtx.isDegraded(),
      },
      ffmpeg: {
        path: ffmpeg.path,
        ok: ffmpeg.ok,
      },
    };
  });

  app.get('/system', async (): Promise<SystemInfoResponse> => {
    return {
      publicHost: env.PUBLIC_HOST,
      ports: {
        http: env.PORT,
        rtsp: env.RTSP_PORT,
        mediamtxApi: env.MEDIAMTX_API_PORT,
        webrtc: env.WEBRTC_PORT,
      },
      rtspBase: `rtsp://${env.PUBLIC_HOST}:${env.RTSP_PORT}`,
      whepBase: `http://${env.PUBLIC_HOST}:${env.WEBRTC_PORT}`,
      limits: {
        maxUploadBytes: env.MAX_UPLOAD_BYTES,
        maxConcurrentTranscodes: env.MAX_CONCURRENT_TRANSCODES,
        transcodeLimitPolicy: env.TRANSCODE_LIMIT_POLICY,
      },
    };
  });
}

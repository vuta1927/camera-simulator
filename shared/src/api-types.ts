/** Shared REST API envelope + system/health types. */

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface HealthResponse {
  ok: boolean;
  mediamtx: {
    running: boolean;
    version: string | null;
    degraded: boolean;
  };
  ffmpeg: {
    path: string;
    ok: boolean;
  };
}

export interface SystemInfoResponse {
  publicHost: string;
  ports: {
    http: number;
    rtsp: number;
    mediamtxApi: number;
    webrtc: number;
  };
  rtspBase: string;
  whepBase: string;
  limits: {
    maxUploadBytes: number;
    maxConcurrentTranscodes: number;
    /** `warn`: starting past the limit proceeds with a warn event; `reject`: server returns 409. */
    transcodeLimitPolicy: 'warn' | 'reject';
  };
}

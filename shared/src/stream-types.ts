/**
 * Core stream domain types shared between server and web.
 * Status is derived at runtime (never persisted) — see api-types.ts.
 */

/** Derived runtime status of a stream (ffmpeg process state ⊕ MediaMTX path readiness). */
export type StreamStatus = 'STOPPED' | 'STARTING' | 'RUNNING' | 'WAITING' | 'ERROR';

/** Where the stream's media originates from. */
export type SourceType = 'file' | 'external';

/** Whether ffmpeg passes the source through untouched or re-encodes it. */
export type StreamMode = 'copy' | 'transcode';

/** Audio handling for a stream. */
export type AudioMode = 'copy' | 'aac' | 'none';

/** Supported output video codecs when transcoding. */
export type VideoCodec = 'h264' | 'h265';

/** ffmpeg's own libx264/libx265 preset ladder — the only values the server's `preset` field accepts. */
export const PRESET_VALUES = [
  'ultrafast',
  'superfast',
  'veryfast',
  'faster',
  'fast',
  'medium',
  'slow',
  'slower',
  'veryslow',
] as const;
export type Preset = (typeof PRESET_VALUES)[number];

/** Whether desired (persisted) state should be started or stopped. */
export type DesiredState = 'running' | 'stopped';

export const STREAM_STATUSES: readonly StreamStatus[] = [
  'STOPPED',
  'STARTING',
  'RUNNING',
  'WAITING',
  'ERROR',
];

export const SOURCE_TYPES: readonly SourceType[] = ['file', 'external'];
export const STREAM_MODES: readonly StreamMode[] = ['copy', 'transcode'];
export const AUDIO_MODES: readonly AudioMode[] = ['copy', 'aac', 'none'];
export const VIDEO_CODECS: readonly VideoCodec[] = ['h264', 'h265'];

/** Full stream record as returned by the API. */
export interface StreamDto {
  id: string;
  name: string;
  path: string;
  sourceType: SourceType;
  videoId: string | null;
  mode: StreamMode;
  videoCodec: VideoCodec | null;
  fps: number | null;
  bitrateKbps: number | null;
  width: number | null;
  height: number | null;
  gop: number | null;
  preset: string | null;
  audioMode: AudioMode;
  audioBitrateKbps: number | null;
  loop: boolean;
  /** File streams only: ffmpeg starts when the first viewer connects and stops after a grace period (status shows WAITING while armed). */
  runOnDemand: boolean;
  /** Opt-in: a second WebRTC-friendly `{path}-preview` publish exists for the browser preview (primary RTSP untouched). */
  whepPreviewTranscode: boolean;
  /** The preview path when `whepPreviewTranscode` is on, else `null`. WHEP players should use `whepPreviewPath ?? path`. */
  whepPreviewPath: string | null;
  publishUser: string | null;
  /** Never returned by the API — presence indicated via `hasPublishAuth`. */
  publishPass?: never;
  hasPublishAuth: boolean;
  desiredState: DesiredState;
  status: StreamStatus;
  rtspUrl: string;
  createdAt: number;
  updatedAt: number;
}

/** Payload accepted by `POST /api/streams`. */
export interface CreateStreamInput {
  name: string;
  path: string;
  sourceType: SourceType;
  videoId?: string | null;
  mode?: StreamMode;
  videoCodec?: VideoCodec;
  fps?: number;
  bitrateKbps?: number;
  width?: number;
  height?: number;
  gop?: number;
  preset?: string;
  audioMode?: AudioMode;
  audioBitrateKbps?: number;
  loop?: boolean;
  runOnDemand?: boolean;
  whepPreviewTranscode?: boolean;
  publishUser?: string;
  publishPass?: string;
}

/**
 * Payload accepted by `PATCH /api/streams/:id` — `sourceType` is immutable,
 * never patchable. Unlike `CreateStreamInput`, `publishUser`/`publishPass`
 * also accept explicit `null` (both together) to clear existing publish
 * auth on an external stream — omitting them entirely means "leave
 * unchanged", which is why `CreateStreamInput`'s narrower `string`-only
 * type doesn't fit here.
 */
export type PatchStreamInput = Partial<Omit<CreateStreamInput, 'sourceType' | 'publishUser' | 'publishPass'>> & {
  publishUser?: string | null;
  publishPass?: string | null;
};

/**
 * Lightweight, frequently-broadcast runtime view of a stream — used by SSE
 * `stream-state`/`snapshot` messages and the `POST /:id/start|stop|restart`
 * action responses. Distinct from `StreamDto` (full CRUD record) so status
 * polling diffs stay small.
 */
export interface RuntimeDto {
  id: string;
  status: StreamStatus;
  readers: number;
  pid: number | null;
  retries: number;
  startedAt: number | null;
  lastExitCode: number | null;
  lastError: string | null;
}

/** Response shape for `POST /api/streams/:id/start|stop|restart`. */
export interface StreamActionResult {
  stream: StreamDto;
  runtime: RuntimeDto;
}

/**
 * Response shape for `PATCH /api/streams/:id`. Chosen contract (review
 * finding R2): a patch that persists successfully always responds 200 with
 * the updated `stream`, even when the automatic restart triggered for a
 * running stream (see H1) fails afterward — the config change itself did
 * succeed and returning an error status for it would be misleading (a
 * retry wouldn't "fix" a save that already happened). `restartWarning` is
 * non-null exactly when that restart step failed; the client surfaces it
 * as a non-fatal warning rather than treating the whole PATCH as failed.
 */
export interface PatchStreamResult {
  stream: StreamDto;
  restartWarning: string | null;
}

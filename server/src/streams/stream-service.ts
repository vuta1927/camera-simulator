import { eq } from 'drizzle-orm';
import type { PatchStreamResult, StreamDto } from '@shared/stream-types';
import { env } from '../config/env';
import { db } from '../db/client';
import { streams, type NewStream, type Stream } from '../db/schema';
import { append as appendEvent } from '../events/stream-event-log';
import { AppError } from '../utils/http-errors';
import { getVideoById } from '../videos/video-service';
import { deletePath } from '../mediamtx/control-api-client';
import { logger } from '../utils/logger';
import { deriveStatus, getRuntime, removeRuntime } from './stream-runtime-registry';
import { assertCopyCompatible, createStreamSchema, parseExternalPatchInput, parseFilePatchInput, type PatchInput } from './stream-validation';
import { syncPublishAuth } from './publish-auth-sync';
import { previewPathFor } from './whep-preview-path';

const log = logger.child('[stream-service]');

/** Maps a DB row + current runtime state into the public API DTO. `status` is always derived, never stored. */
export function toStreamDto(row: Stream): StreamDto {
  const status = deriveStatus(getRuntime(row.id), { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop, runOnDemand: row.runOnDemand }, Date.now());
  return {
    id: row.id,
    name: row.name,
    path: row.path,
    sourceType: row.sourceType,
    videoId: row.videoId,
    mode: row.mode,
    videoCodec: row.videoCodec,
    fps: row.fps,
    bitrateKbps: row.bitrateKbps,
    width: row.width,
    height: row.height,
    gop: row.gop,
    preset: row.preset,
    audioMode: row.audioMode,
    audioBitrateKbps: row.audioBitrateKbps,
    loop: row.loop,
    runOnDemand: row.runOnDemand,
    whepPreviewTranscode: row.whepPreviewTranscode,
    whepPreviewPath: row.whepPreviewTranscode ? previewPathFor(row.path) : null,
    publishUser: row.publishUser,
    hasPublishAuth: row.publishUser !== null,
    desiredState: row.desiredState,
    status,
    rtspUrl: `rtsp://${env.PUBLIC_HOST}:${env.RTSP_PORT}/${row.path}`,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listStreams(): Promise<StreamDto[]> {
  const rows = await db.select().from(streams);
  return rows.map(toStreamDto);
}

/** Fetches the raw DB row (internal use — action handlers need fields `StreamDto` intentionally omits). */
export async function fetchStreamRow(id: string): Promise<Stream> {
  const [row] = await db.select().from(streams).where(eq(streams.id, id));
  if (!row) throw new AppError('NOT_FOUND', 404, `Stream "${id}" not found`);
  return row;
}

export async function getStreamById(id: string): Promise<StreamDto> {
  return toStreamDto(await fetchStreamRow(id));
}

async function assertPathAvailable(path: string, excludeId?: string): Promise<void> {
  const rows = await db.select({ id: streams.id }).from(streams).where(eq(streams.path, path));
  if (rows.some((r) => r.id !== excludeId)) {
    throw new AppError('PATH_TAKEN', 400, `Path "${path}" is already in use by another stream`);
  }
}

function toInsertValues(parsed: ReturnType<typeof createStreamSchema.parse>): NewStream {
  const base = { name: parsed.name, path: parsed.path, sourceType: parsed.sourceType, desiredState: 'stopped' as const };

  if (parsed.sourceType === 'file') {
    return {
      ...base,
      videoId: parsed.videoId,
      mode: parsed.mode,
      videoCodec: parsed.videoCodec,
      fps: parsed.fps,
      bitrateKbps: parsed.bitrateKbps,
      width: parsed.width ?? null,
      height: parsed.height ?? null,
      gop: parsed.gop,
      preset: parsed.preset,
      audioMode: parsed.audioMode,
      audioBitrateKbps: parsed.audioBitrateKbps ?? null,
      loop: parsed.loop,
      runOnDemand: parsed.runOnDemand,
      whepPreviewTranscode: parsed.whepPreviewTranscode,
      publishUser: null,
      publishPass: null,
    };
  }

  return {
    ...base,
    videoId: null,
    mode: 'copy',
    videoCodec: null,
    fps: null,
    bitrateKbps: null,
    width: null,
    height: null,
    gop: null,
    preset: null,
    audioMode: 'copy',
    audioBitrateKbps: null,
    loop: true,
    whepPreviewTranscode: parsed.whepPreviewTranscode,
    publishUser: parsed.publishUser ?? null,
    publishPass: parsed.publishPass ?? null,
  };
}

// No explicit SQLite transaction wraps insert→event→syncPublishAuth (or,
// below, stop→delete→deletePath→sync): better-sqlite3 runs fully
// synchronously and Node is single-threaded, so no other request can ever
// interleave a read/write between these `await` points anyway — the only
// real gap is a `syncPublishAuth`/MediaMTX-call failure *after* the DB row
// already committed, which is an acceptable MVP trade-off (review M5),
// not a concurrency hazard.
export async function createStream(input: unknown): Promise<StreamDto> {
  const parsed = createStreamSchema.parse(input);
  await assertPathAvailable(parsed.path);

  if (parsed.sourceType === 'file') {
    const video = await getVideoById(parsed.videoId);
    if (parsed.mode === 'copy') assertCopyCompatible(video);
  }

  const [row] = await db.insert(streams).values(toInsertValues(parsed)).returning();
  if (!row) throw new AppError('INTERNAL_ERROR', 500, 'Failed to create stream');

  appendEvent(row.id, 'info', `Stream "${row.name}" created`);
  // Unconditional: the anonymous allow-list (see publish-auth-sync.ts) enumerates
  // every known path once any stream has auth configured, so any path-set change
  // — including a plain file stream — must resync it, not just auth'd streams.
  await syncPublishAuth();

  return toStreamDto(row);
}

/**
 * `PATCH /api/streams/:id`. Validated with the row's own sourceType-scoped
 * schema (`parseFilePatchInput`/`parseExternalPatchInput` — see
 * stream-validation.ts H2 doc for why a flat schema was unsafe), then, if
 * the stream is currently running
 * (`desiredState === 'running'`), fully stopped *before* the DB row changes
 * and restarted *after* — a blind `.set()` on a live stream previously left
 * ffmpeg publishing under stale args/path while the DTO's `rtspUrl` and the
 * publish-auth allow-list had already moved on to the new config (review
 * finding H1). `stopStream`/`startStream` are late-imported to avoid a
 * static circular-import cycle with `stream-actions.ts` (same pattern as
 * `deleteStream` below).
 *
 * Response contract (review finding R2): the DB write (this function's only
 * actually-fallible-after-the-fact step being the auto-restart) always
 * either fully applies or throws *before* touching the DB — so once
 * `db.update` below succeeds, the patch itself is committed. If the
 * subsequent restart then fails (e.g. transcode-limit reached, MediaMTX
 * unreachable), that is reported as a non-fatal `restartWarning` on a 200
 * response rather than surfacing as a request error — the alternative
 * (throwing) would tell the client "your PATCH failed" for a config change
 * that in fact persisted, inviting a pointless identical retry.
 */
export async function updateStream(id: string, input: unknown): Promise<PatchStreamResult> {
  const existing = await fetchStreamRow(id);

  let parsed: PatchInput;
  if (existing.sourceType === 'file') {
    const filePatch = parseFilePatchInput(input);
    const modeAfterUpdate = filePatch.mode ?? existing.mode;
    const videoIdAfterUpdate = filePatch.videoId ?? existing.videoId;
    if (modeAfterUpdate === 'copy' && videoIdAfterUpdate) {
      assertCopyCompatible(await getVideoById(videoIdAfterUpdate));
    }
    // Same cross-field rule as create: a transcoded file stream is already WebRTC-friendly.
    const previewAfterUpdate = filePatch.whepPreviewTranscode ?? existing.whepPreviewTranscode;
    if (modeAfterUpdate === 'transcode' && previewAfterUpdate) {
      throw new AppError('VALIDATION_ERROR', 400, 'Preview transcode is only for copy-mode or external streams', {
        field: 'whepPreviewTranscode',
      });
    }
    parsed = filePatch;
  } else {
    parsed = parseExternalPatchInput(input);
  }

  const pathChanged = parsed.path !== undefined && parsed.path !== existing.path;
  if (pathChanged) await assertPathAvailable(parsed.path as string, id);

  const wasRunning = existing.desiredState === 'running';

  // Full stop first — kills ffmpeg (file) / unregisters the MediaMTX path
  // (external) against the row's *current* path/config, before either
  // changes underneath it.
  if (wasRunning) {
    const { stopStream } = await import('./stream-actions');
    await stopStream(id);
  }

  // A rename leaves the old MediaMTX path registered forever otherwise:
  // `stopStream` only tears down the path a file stream never explicitly
  // registers-then-deletes, and a *stopped* stream (running or not) may
  // still have a stale path from a prior run. Best-effort — a 404 (never
  // registered) is already a no-op success inside `deletePath`.
  if (pathChanged) {
    await deletePath(existing.path).catch((err) => log.warn(`failed to delete stale MediaMTX path "${existing.path}": ${String(err)}`));
  }

  const [row] = await db
    .update(streams)
    .set({ ...parsed, updatedAt: Date.now() })
    .where(eq(streams.id, id))
    .returning();
  if (!row) throw new AppError('INTERNAL_ERROR', 500, 'Failed to update stream');

  appendEvent(id, 'info', 'Stream configuration updated');
  await syncPublishAuth();

  let restartWarning: string | null = null;
  if (wasRunning) {
    const { startStream } = await import('./stream-actions');
    try {
      await startStream(id);
    } catch (err) {
      restartWarning = err instanceof Error ? err.message : String(err);
      log.error(`auto-restart after patch failed for stream ${id}: ${restartWarning}`);
      appendEvent(id, 'error', `Configuration saved, but automatic restart failed: ${restartWarning}`);
    }
  }

  return { stream: toStreamDto(await fetchStreamRow(id)), restartWarning };
}

/**
 * Deletes a stream: stops it first if running (kills ffmpeg / unregisters
 * the MediaMTX path), then removes the DB row (cascades `stream_events`)
 * and every in-memory tracking entry — the runtime registry, the ffmpeg
 * manager's managed-process map, and the status poller's per-stream
 * throttle timestamp all otherwise persist forever (review finding M3).
 * Late import of `stopStream` avoids a static circular-import cycle with
 * `stream-actions.ts` (which itself imports `fetchStreamRow`/`toStreamDto`
 * from this module).
 */
export async function deleteStream(id: string): Promise<void> {
  const row = await fetchStreamRow(id);

  if (row.desiredState === 'running') {
    const { stopStream } = await import('./stream-actions');
    await stopStream(id);
  }

  await db.delete(streams).where(eq(streams.id, id));
  removeRuntime(id);

  const { removeManaged } = await import('./ffmpeg-process-manager');
  removeManaged(id);
  const previewManager = await import('./whep-preview-manager');
  await previewManager.stop(id); // no-op when never started; also deletes the preview path
  previewManager.removeManaged(id);
  const { removeStreamTracking } = await import('./status-poller');
  removeStreamTracking(id);

  // Best-effort: the path may already be gone (external's stopStream already
  // deletes it; a never-started stream never registered one) — 404 = success
  // inside deletePath either way. Never fails the delete over MediaMTX cleanup.
  await deletePath(row.path).catch((err) => log.warn(`failed to delete MediaMTX path "${row.path}": ${String(err)}`));
  if (row.whepPreviewTranscode) {
    await deletePath(previewPathFor(row.path)).catch((err) => log.warn(`failed to delete preview path: ${String(err)}`));
  }

  await syncPublishAuth();
}

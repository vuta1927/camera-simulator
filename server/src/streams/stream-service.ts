import { eq } from 'drizzle-orm';
import type { StreamDto } from '@shared/stream-types';
import { env } from '../config/env';
import { db } from '../db/client';
import { streams, type NewStream, type Stream } from '../db/schema';
import { append as appendEvent } from '../events/stream-event-log';
import { AppError } from '../utils/http-errors';
import { getVideoById } from '../videos/video-service';
import { deletePath } from '../mediamtx/control-api-client';
import { logger } from '../utils/logger';
import { deriveStatus, getRuntime, removeRuntime } from './stream-runtime-registry';
import { assertCopyCompatible, createStreamSchema, patchStreamSchema } from './stream-validation';
import { syncPublishAuth } from './publish-auth-sync';

const log = logger.child('[stream-service]');

/** Maps a DB row + current runtime state into the public API DTO. `status` is always derived, never stored. */
export function toStreamDto(row: Stream): StreamDto {
  const status = deriveStatus(getRuntime(row.id), { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop }, Date.now());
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
    publishUser: parsed.publishUser ?? null,
    publishPass: parsed.publishPass ?? null,
  };
}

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

export async function updateStream(id: string, input: unknown): Promise<StreamDto> {
  const existing = await fetchStreamRow(id);
  const parsed = patchStreamSchema.parse(input);

  if (parsed.path && parsed.path !== existing.path) await assertPathAvailable(parsed.path, id);

  if (existing.sourceType === 'file') {
    const modeAfterUpdate = parsed.mode ?? existing.mode;
    const videoIdAfterUpdate = parsed.videoId ?? existing.videoId;
    if (modeAfterUpdate === 'copy' && videoIdAfterUpdate) {
      assertCopyCompatible(await getVideoById(videoIdAfterUpdate));
    }
  }

  const [row] = await db
    .update(streams)
    .set({ ...parsed, updatedAt: Date.now() })
    .where(eq(streams.id, id))
    .returning();
  if (!row) throw new AppError('INTERNAL_ERROR', 500, 'Failed to update stream');

  appendEvent(id, 'info', 'Stream configuration updated');
  await syncPublishAuth();

  return toStreamDto(row);
}

/**
 * Deletes a stream: stops it first if running (kills ffmpeg / unregisters
 * the MediaMTX path), then removes the DB row (cascades `stream_events`)
 * and the in-memory runtime entry. Late import of `stopStream` avoids a
 * static circular-import cycle with `stream-actions.ts` (which itself
 * imports `fetchStreamRow`/`toStreamDto` from this module).
 */
export async function deleteStream(id: string): Promise<void> {
  const row = await fetchStreamRow(id);

  if (row.desiredState === 'running') {
    const { stopStream } = await import('./stream-actions');
    await stopStream(id);
  }

  await db.delete(streams).where(eq(streams.id, id));
  removeRuntime(id);

  // Best-effort: the path may already be gone (external's stopStream already
  // deletes it; a never-started stream never registered one) — 404 = success
  // inside deletePath either way. Never fails the delete over MediaMTX cleanup.
  await deletePath(row.path).catch((err) => log.warn(`failed to delete MediaMTX path "${row.path}": ${String(err)}`));

  await syncPublishAuth();
}

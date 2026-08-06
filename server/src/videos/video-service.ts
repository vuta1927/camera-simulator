import fs from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import type { VideoDto, VideoProbe } from '@shared/video-types';
import { db } from '../db/client';
import { streams, videos, type Video } from '../db/schema';
import { AppError } from '../utils/http-errors';
import { logger } from '../utils/logger';

const log = logger.child('[video-service]');

export interface InsertVideoInput extends VideoProbe {
  id: string;
  originalName: string;
  storedPath: string;
  sizeBytes: number;
}

function toVideoDto(row: Video, usedByStreamCount: number): VideoDto {
  return {
    id: row.id,
    originalName: row.originalName,
    sizeBytes: row.sizeBytes,
    durationSec: row.durationSec,
    videoCodec: row.videoCodec,
    audioCodec: row.audioCodec,
    width: row.width,
    height: row.height,
    fps: row.fps,
    bitrateKbps: row.bitrateKbps,
    createdAt: row.createdAt,
    usedByStreamCount,
  };
}

async function countUsage(videoId: string): Promise<number> {
  const rows = await db.select({ id: streams.id }).from(streams).where(eq(streams.videoId, videoId));
  return rows.length;
}

/** Inserts a newly-uploaded video row (already probed + promoted to `uploadsDir`). */
export async function insertVideo(input: InsertVideoInput): Promise<VideoDto> {
  const [row] = await db.insert(videos).values(input).returning();
  if (!row) throw new AppError('INTERNAL_ERROR', 500, 'Failed to persist uploaded video');
  return toVideoDto(row, 0);
}

/** Lists all library videos with their current in-use stream count. */
export async function listVideos(): Promise<VideoDto[]> {
  const rows = await db.select().from(videos);
  const usageRows = await db.select({ videoId: streams.videoId }).from(streams);

  const countMap = new Map<string, number>();
  for (const { videoId } of usageRows) {
    if (videoId === null) continue;
    countMap.set(videoId, (countMap.get(videoId) ?? 0) + 1);
  }

  return rows.map((row) => toVideoDto(row, countMap.get(row.id) ?? 0));
}

/** Fetches a single video by id. Throws `AppError('NOT_FOUND', 404, ...)` if missing. */
export async function getVideoById(id: string): Promise<VideoDto> {
  const [row] = await db.select().from(videos).where(eq(videos.id, id));
  if (!row) throw new AppError('NOT_FOUND', 404, `Video "${id}" not found`);
  return toVideoDto(row, await countUsage(id));
}

/**
 * Deletes a video: rejects with `AppError('VIDEO_IN_USE', 409, ..., { streams })`
 * if any stream still references it, otherwise unlinks the file (ignoring
 * ENOENT — the file may already be gone) before removing the DB row.
 */
export async function removeVideo(id: string): Promise<void> {
  const [row] = await db.select().from(videos).where(eq(videos.id, id));
  if (!row) throw new AppError('NOT_FOUND', 404, `Video "${id}" not found`);

  const usedBy = await db.select({ id: streams.id, name: streams.name }).from(streams).where(eq(streams.videoId, id));
  if (usedBy.length > 0) {
    throw new AppError('VIDEO_IN_USE', 409, `Video is used by ${usedBy.length} stream(s)`, { streams: usedBy });
  }

  try {
    await fs.unlink(row.storedPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      log.warn(`failed to unlink "${row.storedPath}": ${String(err)}`);
      throw err;
    }
  }

  await db.delete(videos).where(eq(videos.id, id));
}

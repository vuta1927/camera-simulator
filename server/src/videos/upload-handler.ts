import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { nanoid } from 'nanoid';
import type { FastifyRequest } from 'fastify';
import type { VideoDto } from '@shared/video-types';
import { env } from '../config/env';
import { probeVideo } from '../media/ffprobe-metadata';
import { sanitizeExtension, tmpDir, uploadsDir } from '../utils/file-paths';
import { AppError } from '../utils/http-errors';
import { insertVideo } from './video-service';

/**
 * Handles `POST /api/videos`: streams the multipart file straight to a tmp
 * path (never buffered in memory), validates it via ffprobe, then promotes
 * it into `uploadsDir` and inserts the DB row. Any failure along the way
 * unlinks the tmp/partial file so `data/uploads/` never accumulates orphans.
 */
export async function handleVideoUpload(request: FastifyRequest): Promise<VideoDto> {
  const part = await request.file();
  if (!part) {
    throw new AppError('NO_FILE', 400, 'No file field found in multipart request (expected field "file")');
  }

  // Validate the extension before consuming a single byte of the stream.
  const ext = sanitizeExtension(part.filename);

  const id = nanoid();
  const tmpPath = path.join(tmpDir, `${id}.part`);
  const finalPath = path.join(uploadsDir, `${id}${ext}`);

  try {
    try {
      await pipeline(part.file, createWriteStream(tmpPath));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') {
        throw new AppError('DISK_FULL', 507, 'Server disk is full; upload aborted');
      }
      throw err;
    }

    if (part.file.truncated) {
      throw new AppError(
        'FILE_TOO_LARGE',
        413,
        `File exceeds the maximum upload size of ${env.MAX_UPLOAD_BYTES} bytes`,
      );
    }

    const probe = await probeVideo(tmpPath);
    const stat = await fs.stat(tmpPath);
    await fs.rename(tmpPath, finalPath);

    try {
      return await insertVideo({
        id,
        originalName: part.filename,
        storedPath: finalPath,
        sizeBytes: stat.size,
        ...probe,
      });
    } catch (err) {
      // DB insert failed after promotion — remove the now-orphaned final file.
      await fs.unlink(finalPath).catch(() => undefined);
      throw err;
    }
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

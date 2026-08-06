import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';
import { AppError } from './http-errors';
import { logger } from './logger';

const log = logger.child('[file-paths]');

/** Extensions accepted for video library uploads (case-insensitive match on the client filename). */
export const ALLOWED_EXTENSIONS = ['.mp4', '.mkv', '.mov', '.avi'] as const;
export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

/** Promoted, final home for uploaded videos — filenames are `<id><ext>` (see `sanitizeExtension`). */
export const uploadsDir = env.uploadsDir;

/** Scratch dir for in-flight uploads (`<id>.part`) — same volume as `uploadsDir` so `rename` is atomic. */
export const tmpDir = path.join(env.dataDir, 'tmp');

/** Creates `uploadsDir` and `tmpDir` if missing. Safe to call on every boot. */
export function ensureDirs(): void {
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(tmpDir, { recursive: true });
}

/**
 * Validates a client-supplied filename's extension against the allowlist
 * (case-insensitive) and returns it normalized to lowercase. Throws
 * `AppError('UNSUPPORTED_EXTENSION', 400, ...)` when unsupported.
 */
export function sanitizeExtension(originalName: string): AllowedExtension {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext as AllowedExtension)) {
    throw new AppError(
      'UNSUPPORTED_EXTENSION',
      400,
      `Unsupported file extension "${ext || '(none)'}". Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`,
    );
  }
  return ext as AllowedExtension;
}

/**
 * Removes stale `.part` files from `tmpDir` older than `maxAgeMs`. Run once
 * at boot to clean up after crashes/aborted uploads that skipped the normal
 * unlink-on-failure path. Best-effort: individual file errors are logged and
 * skipped, never thrown.
 */
export async function sweepTmp(maxAgeMs: number): Promise<void> {
  let entries: string[];
  try {
    entries = await fsp.readdir(tmpDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }

  const now = Date.now();
  let removed = 0;

  await Promise.all(
    entries.map(async (name) => {
      const filePath = path.join(tmpDir, name);
      try {
        const stat = await fsp.stat(filePath);
        if (now - stat.mtimeMs > maxAgeMs) {
          await fsp.unlink(filePath);
          removed += 1;
        }
      } catch (err) {
        log.warn(`failed to sweep "${filePath}": ${String(err)}`);
      }
    }),
  );

  if (removed > 0) log.info(`swept ${removed} stale tmp file(s)`);
}

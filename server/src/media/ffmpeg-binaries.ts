import { execFileSync } from 'node:child_process';
import ffmpegStaticPath from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { env } from '../config/env';
import { logger } from '../utils/logger';

const log = logger.child('[ffmpeg]');

export interface BinaryCheck {
  path: string;
  ok: boolean;
  version: string | null;
  error: string | null;
}

export interface FfmpegBinaries {
  ffmpeg: BinaryCheck;
  ffprobe: BinaryCheck;
}

/** Resolves the ffmpeg binary path: env override → bundled `ffmpeg-static`. */
function resolveFfmpegPath(): string {
  if (env.FFMPEG_PATH) return env.FFMPEG_PATH;
  if (!ffmpegStaticPath) throw new Error('ffmpeg-static did not resolve a binary path for this platform');
  return ffmpegStaticPath;
}

/** Resolves the ffprobe binary path: env override → bundled `ffprobe-static`. */
function resolveFfprobePath(): string {
  if (env.FFPROBE_PATH) return env.FFPROBE_PATH;
  return ffprobeStatic.path;
}

function checkBinary(binPath: string): BinaryCheck {
  try {
    const output = execFileSync(binPath, ['-version'], { encoding: 'utf-8', windowsHide: true });
    const version = output.split('\n')[0]?.trim() ?? null;
    return { path: binPath, ok: true, version, error: null };
  } catch (err) {
    return { path: binPath, ok: false, version: null, error: err instanceof Error ? err.message : String(err) };
  }
}

let cached: FfmpegBinaries | null = null;

/** Resolves and verifies both binaries once at boot; result is cached for the process lifetime. */
export function verifyBinaries(): FfmpegBinaries {
  if (cached) return cached;

  const ffmpegPath = resolveFfmpegPath();
  const ffprobePath = resolveFfprobePath();

  const ffmpeg = checkBinary(ffmpegPath);
  const ffprobe = checkBinary(ffprobePath);

  if (!ffmpeg.ok) log.error(`ffmpeg verification failed at "${ffmpegPath}": ${ffmpeg.error}`);
  if (!ffprobe.ok) log.error(`ffprobe verification failed at "${ffprobePath}": ${ffprobe.error}`);
  if (ffmpeg.ok && ffprobe.ok) log.info(`verified ffmpeg (${ffmpeg.version}) and ffprobe (${ffprobe.version})`);

  cached = { ffmpeg, ffprobe };
  return cached;
}

import { spawn } from 'node:child_process';
import type { VideoProbe } from '@shared/video-types';
import { AppError } from '../utils/http-errors';
import { logger } from '../utils/logger';
import { verifyBinaries } from './ffmpeg-binaries';

const log = logger.child('[ffprobe]');

const PROBE_TIMEOUT_MS = 15000;
const STDERR_TAIL_CHARS = 500;

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
}

interface FfprobeFormat {
  duration?: string;
  bit_rate?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: FfprobeFormat;
}

/**
 * Parses ffprobe's `r_frame_rate` fraction string (e.g. `"30000/1001"`) into
 * a decimal fps value. Returns `0` for missing/unparsable input rather than
 * throwing — a bad frame-rate string shouldn't fail the whole probe.
 */
export function parseFrameRate(rFrameRate: string | undefined): number {
  if (!rFrameRate) return 0;
  const [numStr, denStr] = rFrameRate.split('/');
  const num = Number(numStr);
  const den = denStr === undefined ? 1 : Number(denStr);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
  return num / den;
}

function toNonNegativeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * Spawns ffprobe against `filePath`, parses its JSON output, and extracts
 * `VideoProbe` metadata. Requires at least one video stream — files without
 * one (e.g. audio-only, or non-media files renamed with a video extension)
 * are rejected with `NOT_A_VIDEO`. Bounded by a 15s timeout to guard against
 * hangs on corrupt input.
 */
export function probeVideo(filePath: string): Promise<VideoProbe> {
  const ffprobePath = verifyBinaries().ffprobe.path;
  const args = ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', filePath];

  return new Promise<VideoProbe>((resolve, reject) => {
    const child = spawn(ffprobePath, args, { windowsHide: true });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new AppError('PROBE_FAILED', 400, 'ffprobe timed out while analyzing the file'));
    }, PROBE_TIMEOUT_MS);

    child.stdout?.on('data', (buf: Buffer) => {
      stdout += buf.toString();
    });
    child.stderr?.on('data', (buf: Buffer) => {
      stderr += buf.toString();
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new AppError('PROBE_FAILED', 400, `Failed to launch ffprobe: ${err.message}`));
    });

    child.on('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code !== 0) {
        log.warn(`ffprobe exited ${code}: ${stderr.trim().slice(0, STDERR_TAIL_CHARS)}`);
        reject(new AppError('PROBE_FAILED', 400, 'ffprobe failed to analyze the file'));
        return;
      }

      try {
        const parsed = JSON.parse(stdout) as FfprobeOutput;
        const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
        if (!videoStream) {
          reject(new AppError('NOT_A_VIDEO', 400, 'File does not contain a video stream'));
          return;
        }
        const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');

        resolve({
          videoCodec: videoStream.codec_name ?? 'unknown',
          audioCodec: audioStream?.codec_name ?? null,
          width: toNonNegativeNumber(videoStream.width),
          height: toNonNegativeNumber(videoStream.height),
          fps: parseFrameRate(videoStream.r_frame_rate),
          durationSec: toNonNegativeNumber(parsed.format?.duration),
          bitrateKbps: Math.round(toNonNegativeNumber(parsed.format?.bit_rate) / 1000),
        });
      } catch (err) {
        reject(
          new AppError(
            'PROBE_FAILED',
            400,
            `Failed to parse ffprobe output: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      }
    });
  });
}

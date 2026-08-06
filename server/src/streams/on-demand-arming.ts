import { env } from '../config/env';
import type { Stream, Video } from '../db/schema';
import { append as appendEvent } from '../events/stream-event-log';
import { addPath, patchPath } from '../mediamtx/control-api-client';
import { verifyBinaries } from '../media/ffmpeg-binaries';
import { logger } from '../utils/logger';
import { buildFfmpegArgs } from './ffmpeg-args-builder';
import { buildRunOnDemandCommand, hasUnsafeTokens } from './run-on-demand-command';
import { buildWhepPreviewArgs } from './whep-preview-args-builder';
import { previewPathFor } from './whep-preview-path';

const log = logger.child('[on-demand]');

/** MediaMTX kills the command if the path isn't ready within this window — generous for slow disks. */
const START_TIMEOUT = '15s';

function closeAfter(): string {
  return `${Math.max(1, Math.round(env.ON_DEMAND_GRACE_MS / 1000))}s`;
}

/**
 * Arms a file stream as a native MediaMTX runOnDemand path: MediaMTX spawns
 * the publish ffmpeg when the first viewer connects and stops it
 * `ON_DEMAND_GRACE_MS` after the last one leaves. No app-side process exists
 * while armed (status derives from `ready`: WAITING → RUNNING).
 *
 * Returns `false` when any command token contains whitespace — MediaMTX
 * tokenises the command on spaces with no quoting (spike-verified: such a
 * command silently never spawns), so the caller must fall back to the
 * always-on spawn instead.
 *
 * `addPath` then `patchPath`: `addPath` treats "already exists" as success
 * WITHOUT updating the conf, so a follow-up patch is required to overwrite a
 * stale conf left by a previous always-on run of the same path.
 */
export async function armOnDemandPath(row: Stream, video: Video): Promise<boolean> {
  const ffmpegPath = verifyBinaries().ffmpeg.path;
  const args = buildFfmpegArgs({
    stream: row,
    inputPath: video.storedPath,
    rtspUrl: `rtsp://127.0.0.1:${env.RTSP_PORT}/${row.path}`,
    sourceWidth: video.width,
    sourceHeight: video.height,
  });

  const unsafe = hasUnsafeTokens({ ffmpegPath, args });
  if (unsafe.length > 0) {
    appendEvent(
      row.id,
      'error',
      `On-demand unavailable: a path contains spaces (${unsafe[0]}) — MediaMTX cannot execute it. Falling back to always-on.`,
    );
    log.warn(`stream ${row.id}: unsafe runOnDemand tokens, falling back to always-on`);
    return false;
  }

  // loop=false: a natural EOF (ffmpeg exit 0) must NOT be auto-restarted by
  // MediaMTX, or a finite clip would replay forever (review Low finding).
  await registerRunOnDemandConf(row.path, ffmpegPath, args, row.loop);
  return true;
}

/**
 * Preview cascade for on-demand streams (phase 02 × 03): the preview path is
 * itself registered as runOnDemand. A browser attaching to `{path}-preview`
 * triggers the preview ffmpeg, which attaches to the primary path as a
 * reader, which triggers the primary ffmpeg — both close after their grace
 * periods. An eagerly-spawned preview would instead pin the on-demand
 * primary open forever (it is a permanent reader).
 *
 * Returns `false` (preview skipped, error event logged) on unsafe tokens.
 */
export async function armOnDemandPreviewPath(row: Stream): Promise<boolean> {
  const ffmpegPath = verifyBinaries().ffmpeg.path;
  const args = buildWhepPreviewArgs({
    sourceRtspUrl: `rtsp://127.0.0.1:${env.RTSP_PORT}/${row.path}`,
    targetRtspUrl: `rtsp://127.0.0.1:${env.RTSP_PORT}/${previewPathFor(row.path)}`,
    bitrateKbps: row.bitrateKbps,
    fps: row.fps,
  });

  const unsafe = hasUnsafeTokens({ ffmpegPath, args });
  if (unsafe.length > 0) {
    appendEvent(row.id, 'error', `WHEP preview unavailable in on-demand mode: a path contains spaces (${unsafe[0]}).`);
    return false;
  }

  await registerRunOnDemandConf(previewPathFor(row.path), ffmpegPath, args);
  return true;
}

async function registerRunOnDemandConf(pathName: string, ffmpegPath: string, args: string[], restart = true): Promise<void> {
  const conf = {
    source: 'publisher',
    runOnDemand: buildRunOnDemandCommand({ ffmpegPath, args }),
    runOnDemandRestart: restart,
    runOnDemandStartTimeout: START_TIMEOUT,
    runOnDemandCloseAfter: closeAfter(),
  };
  await addPath(pathName, conf);
  await patchPath(pathName, conf); // enforce the conf when addPath hit an existing (possibly stale) path
}

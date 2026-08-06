import { eq } from 'drizzle-orm';
import type { StreamActionResult } from '@shared/stream-types';
import { db } from '../db/client';
import { streams, videos, type Stream, type Video } from '../db/schema';
import { append as appendEvent } from '../events/stream-event-log';
import { eventBus } from '../events/event-bus';
import { AppError } from '../utils/http-errors';
import { logger } from '../utils/logger';
import { env } from '../config/env';
import { addPath, deletePath } from '../mediamtx/control-api-client';
import * as ffmpegManager from './ffmpeg-process-manager';
import { armOnDemandPath } from './on-demand-arming';
import * as previewManager from './whep-preview-manager';
import { registerExternalPath, unregisterExternalPath } from './external-path-manager';
import { syncPublishAuth } from './publish-auth-sync';
import * as registry from './stream-runtime-registry';
import { decideTranscodeLimit } from './transcode-limit-policy';
import { assertCopyCompatible } from './stream-validation';
import { fetchStreamRow, toStreamDto } from './stream-service';

const log = logger.child('[stream-actions]');

async function setDesiredState(id: string, desiredState: 'running' | 'stopped'): Promise<void> {
  await db.update(streams).set({ desiredState, updatedAt: Date.now() }).where(eq(streams.id, id));
}

async function fetchVideoRow(id: string): Promise<Video> {
  const [row] = await db.select().from(videos).where(eq(videos.id, id));
  if (!row) throw new AppError('NOT_FOUND', 404, `Video "${id}" not found`);
  return row;
}

/** Live primary transcodes + live WHEP preview transcodes — both burn encoder CPU against the same limit. */
async function countActiveTranscodes(): Promise<number> {
  const rows = await db.select({ id: streams.id }).from(streams).where(eq(streams.mode, 'transcode'));
  return rows.filter((r) => ffmpegManager.isRunning(r.id)).length + previewManager.activeCount();
}

function buildActionResult(row: Stream): StreamActionResult {
  const now = Date.now();
  const context = { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop, runOnDemand: row.runOnDemand };
  return {
    stream: toStreamDto(row),
    runtime: registry.toRuntimeDto(row.id, registry.getRuntime(row.id), context, now),
  };
}

/**
 * MediaMTX (with `paths: {}` in config, no catch-all) rejects a publish to
 * any unconfigured path name — file streams need the same `addPath`
 * registration external streams do, just without the "awaiting publisher"
 * status semantics (file-stream readiness is governed by ffmpeg process
 * state, not this call). `addPath` already treats "already registered"
 * (400 + confirmed via `getPathConfig`) as success, so this is safe to call
 * on every start.
 */
async function ensureFileStreamPathRegistered(row: Stream): Promise<void> {
  try {
    await addPath(row.path, { source: 'publisher' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    appendEvent(row.id, 'error', `Failed to register path "${row.path}" on MediaMTX: ${message}`);
    throw err;
  }
}

async function startFileStream(row: Stream): Promise<void> {
  // A copy-mode stream with an eager WHEP preview transcode still spawns an
  // encoder — gate it like a transcode (review M5). On-demand previews are
  // MediaMTX-spawned later and can't be gated here.
  const spawnsEncoder = row.mode === 'transcode' || (row.whepPreviewTranscode && !row.runOnDemand);
  const decision = decideTranscodeLimit({
    mode: spawnsEncoder ? 'transcode' : row.mode,
    activeTranscodes: await countActiveTranscodes(),
    limit: env.MAX_CONCURRENT_TRANSCODES,
    policy: env.TRANSCODE_LIMIT_POLICY,
  });
  // `reject` must fire before any DB mutation — the 409 leaves desiredState untouched.
  if (!decision.allow) throw new AppError('TRANSCODE_LIMIT', 409, decision.message);
  if (!row.videoId) throw new AppError('INVALID_STREAM', 400, 'File stream is missing a video reference');

  const video = await fetchVideoRow(row.videoId);
  if (row.mode === 'copy') assertCopyCompatible(video);

  // On-demand (phase 03, Branch B): MediaMTX spawns ffmpeg when the first
  // viewer connects — no app-side process while armed. Falls back to the
  // normal always-on spawn when the command would contain spaces (MediaMTX
  // tokenises on spaces with no quoting; spike-verified silent failure).
  if (row.runOnDemand) {
    let armed: boolean;
    try {
      armed = await armOnDemandPath(row, video);
    } catch (err) {
      appendEvent(row.id, 'error', `Failed to arm on-demand path "${row.path}": ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
    if (armed) {
      await setDesiredState(row.id, 'running');
      registry.patchRuntime(row.id, { retries: 0, lastError: null, lastExitCode: null });
      previewManager.start({ ...row, desiredState: 'running' });
      appendEvent(row.id, 'info', 'Armed (on demand) — ffmpeg starts when the first viewer connects');
      if (decision.warning !== null) appendEvent(row.id, 'warn', decision.warning);
      return;
    }
  }

  await ensureFileStreamPathRegistered(row);

  await setDesiredState(row.id, 'running');
  registry.patchRuntime(row.id, { retries: 0, lastError: null, lastExitCode: null });
  ffmpegManager.start({ ...row, desiredState: 'running' }, video.storedPath);
  previewManager.start({ ...row, desiredState: 'running' });
  appendEvent(row.id, 'info', 'Start requested');
  if (decision.warning !== null) appendEvent(row.id, 'warn', decision.warning);
}

async function startExternalStream(row: Stream): Promise<void> {
  await setDesiredState(row.id, 'running');
  registry.patchRuntime(row.id, { retries: 0, lastError: null });
  try {
    await registerExternalPath(row);
  } finally {
    await syncPublishAuth();
  }
  previewManager.start(row);
  appendEvent(row.id, 'info', 'Start requested (awaiting publisher)');
}

export async function startStream(id: string): Promise<StreamActionResult> {
  const row = await fetchStreamRow(id);
  if (row.sourceType === 'file') {
    await startFileStream(row);
  } else {
    await startExternalStream(row);
  }
  return buildActionResult(await fetchStreamRow(id));
}

export async function stopStream(id: string): Promise<StreamActionResult> {
  const row = await fetchStreamRow(id);
  await setDesiredState(id, 'stopped');

  await previewManager.stop(id);
  if (row.sourceType === 'file') {
    await ffmpegManager.stop(id);
    // On-demand: the path config (and any MediaMTX-spawned ffmpeg) lives in
    // MediaMTX — deleting the path both disarms it and kills the child.
    if (row.runOnDemand) {
      await deletePath(row.path).catch((err) => log.warn(`failed to delete on-demand path "${row.path}": ${String(err)}`));
    }
    appendEvent(id, 'info', 'Stop requested');
  } else {
    await unregisterExternalPath(row);
    await syncPublishAuth();
    appendEvent(id, 'info', 'Stopped, path unregistered');
  }

  return buildActionResult(await fetchStreamRow(id));
}

export async function restartStream(id: string): Promise<StreamActionResult> {
  await stopStream(id);
  return startStream(id);
}

/**
 * Re-establishes every `desired_state='running'` stream against MediaMTX:
 * re-adds file-stream paths and (re)spawns ffmpeg if it isn't already
 * running (a no-op guard inside `ffmpegManager.start` skips already-alive
 * processes; a dead one — e.g. retries exhausted — gets a fresh attempt),
 * and re-registers external paths. Used both at boot and whenever the
 * status poller observes MediaMTX come back up after an outage — MediaMTX
 * only persists `paths: {}` in its config file, so *any* restart of the
 * MediaMTX process itself (crash, or our own supervisor's auto-restart)
 * wipes every runtime-added path and nothing else would re-add them.
 */
async function reconcileRunningStreams(reason: string): Promise<void> {
  const rows = await db.select().from(streams).where(eq(streams.desiredState, 'running'));

  for (const row of rows) {
    registry.patchRuntime(row.id, { retries: 0 });
    try {
      if (row.sourceType === 'file') {
        if (!row.videoId) {
          log.warn(`stream ${row.id} has desiredState=running but no videoId; skipping`);
          continue;
        }
        const video = await fetchVideoRow(row.videoId);
        if (row.runOnDemand && (await armOnDemandPath(row, video).catch(() => false))) {
          previewManager.start(row);
          appendEvent(row.id, 'info', `Reconciled (${reason}): on-demand path re-armed`);
          continue;
        }
        await ensureFileStreamPathRegistered(row);
        if (!ffmpegManager.isRunning(row.id)) ffmpegManager.start(row, video.storedPath);
        previewManager.start(row);
        appendEvent(row.id, 'info', `Reconciled (${reason}): path ensured, ffmpeg running`);
      } else {
        await registerExternalPath(row);
        previewManager.start(row);
        appendEvent(row.id, 'info', `Reconciled (${reason}): path re-registered`);
      }
    } catch (err) {
      log.error(`reconcile (${reason}) failed for stream ${row.id}: ${String(err)}`);
    }
  }

  // Unconditional: mediamtx resets to its pristine default authInternalUsers on
  // every restart, so the allow-list must be rebuilt from DB state every time
  // regardless of whether any stream happened to be running.
  await syncPublishAuth();
}

/** Called once at boot: restarts everything with `desired_state='running'`. */
export async function reconcileOnBoot(): Promise<void> {
  await reconcileRunningStreams('boot');
}

/**
 * Called by the status poller on a MediaMTX down→up transition — see
 * `reconcileRunningStreams` for why a mid-flight MediaMTX restart otherwise
 * strands every active stream (stale path config, ffmpeg backoff exhausts
 * against a 400 that has nothing to do with the original failure).
 */
export async function reconcileAfterMediamtxRecovery(): Promise<void> {
  await reconcileRunningStreams('mediamtx recovered');
}

/** Wired to `event-bus`'s `natural-stop` (file stream ended, exit 0, loop off) — persists `desired_state=stopped`. */
export function onNaturalStop({ streamId }: { streamId: string }): void {
  setDesiredState(streamId, 'stopped').catch((err) => log.error(`failed to persist natural stop for ${streamId}: ${String(err)}`));
}
eventBus.on('natural-stop', onNaturalStop);

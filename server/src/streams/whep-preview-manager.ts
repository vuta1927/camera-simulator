import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { env } from '../config/env';
import type { Stream } from '../db/schema';
import { append as appendEvent } from '../events/stream-event-log';
import { addPath, deletePath, resolveMediamtxAddress } from '../mediamtx/control-api-client';
import { verifyBinaries } from '../media/ffmpeg-binaries';
import { logger } from '../utils/logger';
import { MAX_RETRIES, nextDelayMs } from '../utils/backoff';
import { killTree, registerChild, unregisterChild } from '../utils/process-kill';
import { buildFfmpegSpawnOptions } from './ffmpeg-spawn-options';
import type { SpawnFn } from './ffmpeg-process-manager';
import { buildWhepPreviewArgs } from './whep-preview-args-builder';
import { previewPathFor } from './whep-preview-path';

const log = logger.child('[whep-preview]');

/**
 * The primary path is not ready the instant its publisher spawns — a fixed
 * start delay lets it come up; the retry/backoff loop absorbs the rest
 * (KISS: no readiness-poll loop). Env override exists for tests only.
 */
const START_DELAY_MS = Number(process.env.WHEP_PREVIEW_START_DELAY_MS) || 2000;

interface ManagedPreview {
  streamId: string;
  stream: Stream;
  proc: ChildProcess | null;
  manualStop: boolean;
  retries: number;
  startTimer: NodeJS.Timeout | null;
  restartTimer: NodeJS.Timeout | null;
  /** Same double-spawn defence as the primary manager: an in-flight async attempt bails when superseded. */
  generation: number;
}

const managed = new Map<string, ManagedPreview>();

let spawnImpl: SpawnFn = nodeSpawn;

export function setSpawnImplForTests(fn: SpawnFn): void {
  spawnImpl = fn;
}

export function resetSpawnImplForTests(): void {
  spawnImpl = nodeSpawn;
}

export function isRunning(streamId: string): boolean {
  return managed.get(streamId)?.proc != null;
}

/** Live preview transcodes — counted toward `MAX_CONCURRENT_TRANSCODES` alongside primary transcodes. */
export function activeCount(): number {
  return [...managed.values()].filter((e) => e.proc != null).length;
}

/**
 * Starts the preview publisher for a stream (no-op unless
 * `whepPreviewTranscode` is on, or if already running). A failing preview
 * never affects the primary stream's status — it only logs stream events.
 *
 * On-demand streams (phase 03) get the cascade variant instead: the preview
 * path is registered as a MediaMTX runOnDemand path (no app-side process) —
 * an eager preview ffmpeg would be a permanent reader pinning the on-demand
 * primary open forever. The tracking entry is still created so `stop()`
 * deletes the preview path on stop/delete.
 */
export function start(stream: Stream): void {
  if (!stream.whepPreviewTranscode || isRunning(stream.id)) return;
  if (stream.runOnDemand) {
    const entry: ManagedPreview = {
      streamId: stream.id, stream, proc: null, manualStop: false, retries: 0, startTimer: null, restartTimer: null, generation: 0,
    };
    managed.set(stream.id, entry);
    void import('./on-demand-arming')
      .then(async ({ armOnDemandPreviewPath }) => {
        await armOnDemandPreviewPath(stream);
        // stop() may have run while the arming round-trips were in flight —
        // clean up the just-registered path so it doesn't outlive the stream.
        if (entry.manualStop) await deletePath(previewPathFor(stream.path));
      })
      .catch((err) => log.warn(`failed to arm on-demand preview for ${stream.id}: ${String(err)}`));
    return;
  }

  const entry: ManagedPreview = managed.get(stream.id) ?? {
    streamId: stream.id,
    stream,
    proc: null,
    manualStop: false,
    retries: 0,
    startTimer: null,
    restartTimer: null,
    generation: 0,
  };
  entry.stream = stream;
  entry.manualStop = false;
  entry.retries = 0;
  entry.generation += 1;
  clearTimers(entry);
  managed.set(stream.id, entry);

  const myGeneration = entry.generation;
  entry.startTimer = setTimeout(() => {
    entry.startTimer = null;
    if (!entry.manualStop && entry.generation === myGeneration) void spawnPreview(entry);
  }, START_DELAY_MS);
}

function clearTimers(entry: ManagedPreview): void {
  if (entry.startTimer) {
    clearTimeout(entry.startTimer);
    entry.startTimer = null;
  }
  if (entry.restartTimer) {
    clearTimeout(entry.restartTimer);
    entry.restartTimer = null;
  }
}

async function spawnPreview(entry: ManagedPreview): Promise<void> {
  const myGeneration = entry.generation;
  const previewPath = previewPathFor(entry.stream.path);

  try {
    await addPath(previewPath, { source: 'publisher' });
  } catch (err) {
    // Same generation guard as the success path — a superseded attempt must
    // not schedule a retry on top of the newer one (review M3).
    if (entry.manualStop || entry.generation !== myGeneration) return;
    handlePreviewExit(entry, null, `preview path registration failed: ${String(err)}`);
    return;
  }
  if (entry.manualStop || entry.generation !== myGeneration) return;

  const rtspHost = await resolveMediamtxAddress();
  if (entry.manualStop || entry.generation !== myGeneration) return;

  const ffmpegPath = verifyBinaries().ffmpeg.path;
  const args = buildWhepPreviewArgs({
    sourceRtspUrl: `rtsp://${rtspHost}:${env.RTSP_PORT}/${entry.stream.path}`,
    targetRtspUrl: `rtsp://${rtspHost}:${env.RTSP_PORT}/${previewPath}`,
    bitrateKbps: entry.stream.bitrateKbps,
    fps: entry.stream.fps,
  });

  const proc = spawnImpl(ffmpegPath, args, buildFfmpegSpawnOptions());
  entry.proc = proc;
  if (proc.pid) registerChild(proc.pid);

  proc.on('error', (err) => {
    if (entry.proc !== proc) return;
    entry.proc = null;
    handlePreviewExit(entry, null, err.message);
  });

  proc.on('exit', (code) => {
    if (proc.pid) unregisterChild(proc.pid);
    if (entry.proc !== proc) return;
    entry.proc = null;
    handlePreviewExit(entry, code, null);
  });
}

function handlePreviewExit(entry: ManagedPreview, code: number | null, errorMessage: string | null): void {
  if (entry.manualStop) return;

  entry.retries += 1;
  if (entry.retries > MAX_RETRIES) {
    appendEvent(entry.streamId, 'error', 'WHEP preview transcode failed — RTSP unaffected');
    log.error(`preview for ${entry.streamId} gave up after ${MAX_RETRIES} attempts (${errorMessage ?? `exit code ${code}`})`);
    return;
  }

  const delay = nextDelayMs(entry.retries - 1);
  log.warn(`preview for ${entry.streamId} exited (${errorMessage ?? `code ${code}`}); retrying in ${delay}ms (${entry.retries}/${MAX_RETRIES})`);
  entry.restartTimer = setTimeout(() => {
    entry.restartTimer = null;
    void spawnPreview(entry);
  }, delay);
}

/** Stops the preview process and deletes its MediaMTX path (best-effort). Safe to call when nothing is running. */
export async function stop(streamId: string): Promise<void> {
  const entry = managed.get(streamId);
  if (!entry) return;

  entry.manualStop = true;
  clearTimers(entry);

  const proc = entry.proc;
  if (proc?.pid) {
    const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()));
    await killTree(proc.pid);
    await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 5000))]);
  }
  entry.proc = null;

  await deletePath(previewPathFor(entry.stream.path)).catch((err) =>
    log.warn(`failed to delete preview path "${previewPathFor(entry.stream.path)}": ${String(err)}`),
  );
}

/** Stops every preview process — wired into graceful shutdown to guarantee zero orphans. */
export async function stopAll(): Promise<void> {
  await Promise.all([...managed.keys()].map((id) => stop(id)));
}

/** Drops the tracking entry after a stream delete (mirrors `ffmpegManager.removeManaged`, review finding M3). */
export function removeManaged(streamId: string): void {
  const entry = managed.get(streamId);
  if (entry?.proc) return;
  managed.delete(streamId);
}

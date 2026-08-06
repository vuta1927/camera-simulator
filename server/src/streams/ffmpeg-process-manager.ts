import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { env } from '../config/env';
import type { Stream } from '../db/schema';
import { append as appendEvent } from '../events/stream-event-log';
import { addPath, resolveMediamtxAddress } from '../mediamtx/control-api-client';
import { verifyBinaries } from '../media/ffmpeg-binaries';
import { logger } from '../utils/logger';
import { killTree, registerChild, unregisterChild } from '../utils/process-kill';
import { buildFfmpegArgs } from './ffmpeg-args-builder';
import { handleExit } from './ffmpeg-exit-handler';
import { buildFfmpegSpawnOptions } from './ffmpeg-spawn-options';
import * as registry from './stream-runtime-registry';
import { classifyStderrLine } from './stderr-classifier';

const log = logger.child('[ffmpeg]');

/** Alive this long without exiting resets the crash-retry counter to 0. */
const HEALTH_RESET_MS = 60_000;
const STDERR_TAIL_LINES = 100;
/** Bounds `stop()`'s wait for the child's own `exit` event after `killTree` fires (defense in depth). */
const STOP_EXIT_WAIT_MS = 5000;

interface ManagedStream {
  streamId: string;
  stream: Stream;
  inputPath: string;
  proc: ChildProcess | null;
  manualStop: boolean;
  restartTimer: NodeJS.Timeout | null;
  healthTimer: NodeJS.Timeout | null;
  stderrTail: string[];
  /** Bumped by every `start()` call — lets an in-flight `spawnProcess` attempt detect it's been superseded (see M1 doc on `start()`). */
  generation: number;
}

const managed = new Map<string, ManagedStream>();

/** Narrowed to the single 3-arg shape this module actually calls — the real (overloaded) `spawn` satisfies it structurally. */
export type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;
let spawnImpl: SpawnFn = nodeSpawn;

/**
 * Test-only seam: swap the real `child_process.spawn` call for a fake
 * implementation (e.g. a trivial long-lived Node child instead of real
 * ffmpeg) so integration tests exercise this module's real backoff/exit/
 * registry/publish-auth wiring end-to-end without spawning actual ffmpeg.
 * Production code never calls this — the default is always the real spawn.
 */
export function setSpawnImplForTests(fn: SpawnFn): void {
  spawnImpl = fn;
}

export function resetSpawnImplForTests(): void {
  spawnImpl = nodeSpawn;
}

export function isRunning(streamId: string): boolean {
  return managed.get(streamId)?.proc != null;
}

export function getStderrTail(streamId: string): string[] {
  return managed.get(streamId)?.stderrTail ?? [];
}

/**
 * Starts (or no-ops if already running) ffmpeg for a file-source stream.
 *
 * `generation` is bumped unconditionally on every call — including a
 * stop()-then-immediate-start() where `isRunning` is still `false` because
 * the *previous* attempt's `spawnProcess` is mid-`addPath` await with
 * `entry.proc` not yet set. Without this, that old in-flight call sees
 * `manualStop` already reset back to `false` by this new `start()` and
 * spawns anyway, alongside the new attempt this call kicks off — two live
 * ffmpeg processes for one stream (review finding M1, exercised by
 * `restartStream`'s stop-then-start sequence). `spawnProcess` snapshots
 * `entry.generation` before its first await and bails if it no longer
 * matches after — i.e. a newer `start()` has since superseded it.
 */
export function start(stream: Stream, inputPath: string): void {
  if (isRunning(stream.id)) return;

  const entry: ManagedStream = managed.get(stream.id) ?? {
    streamId: stream.id,
    stream,
    inputPath,
    proc: null,
    manualStop: false,
    restartTimer: null,
    healthTimer: null,
    stderrTail: [],
    generation: 0,
  };
  entry.stream = stream;
  entry.inputPath = inputPath;
  entry.manualStop = false;
  entry.generation += 1;
  if (entry.restartTimer) {
    clearTimeout(entry.restartTimer);
    entry.restartTimer = null;
  }
  managed.set(stream.id, entry);

  void spawnProcess(entry);
}

/**
 * Re-registers the path on every spawn attempt — not just the first — before
 * launching ffmpeg. MediaMTX only persists `paths: {}` in its config file, so
 * any restart of the MediaMTX process itself (crash, or our own supervisor's
 * fast auto-restart, which is often quicker than the status poller's 3-tick
 * down-detection window) silently wipes every runtime-added path. Without
 * this, a crash-restart backoff cycle spins forever against a stale "path
 * not configured" 400 that has nothing to do with the original failure.
 * `addPath` is cheap to call redundantly (idempotent 400→confirm path).
 */
async function spawnProcess(entry: ManagedStream): Promise<void> {
  const myGeneration = entry.generation;

  try {
    await addPath(entry.stream.path, { source: 'publisher' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error(`failed to register path "${entry.stream.path}" before spawn: ${message}`);
    handleExit(entry, null, `path registration failed: ${message}`, () => void spawnProcess(entry));
    return;
  }

  // A stop()/restart could have raced this async registration — bail if so.
  // The generation check catches the narrower M1 race a manualStop check
  // alone misses: an immediate start() after this attempt began resets
  // manualStop back to false, but also bumps generation, so this now-stale
  // attempt still correctly bails instead of double-spawning.
  if (entry.manualStop || entry.generation !== myGeneration) return;

  const rtspHost = await resolveMediamtxAddress();
  if (entry.manualStop || entry.generation !== myGeneration) return;

  const ffmpegPath = verifyBinaries().ffmpeg.path;
  const rtspUrl = `rtsp://${rtspHost}:${env.RTSP_PORT}/${entry.stream.path}`;
  const args = buildFfmpegArgs({ stream: entry.stream, inputPath: entry.inputPath, rtspUrl });

  const proc = spawnImpl(ffmpegPath, args, buildFfmpegSpawnOptions());
  entry.proc = proc;
  if (proc.pid) registerChild(proc.pid);

  const startedAt = Date.now();
  registry.patchRuntime(entry.streamId, { pid: proc.pid ?? null, startedAt, lastExitCode: null, ready: false });

  proc.stderr?.on('data', (buf: Buffer) => {
    for (const line of buf.toString().split(/\r?\n/).filter(Boolean)) {
      entry.stderrTail.push(line);
      if (entry.stderrTail.length > STDERR_TAIL_LINES) entry.stderrTail.shift();
      const level = classifyStderrLine(line);
      if (level) appendEvent(entry.streamId, level, line);
    }
  });

  // Both handlers are scoped to this specific `proc` closure but read/write
  // the *shared* `entry` — guard with an identity check (`entry.proc ===
  // proc`) before touching it. Without this, a slow kill (e.g. `stop()`'s
  // bounded wait already gave up, or the OS took >5s to actually reap it)
  // that finally fires its 'exit' *after* a newer `start()` has already
  // installed a fresh `proc` on the same entry would null out the NEW
  // process's tracking and schedule a bogus respawn on top of an already
  // — running stream (review finding R1).
  proc.on('error', (err) => {
    log.error(`spawn error for ${entry.streamId}: ${String(err)}`);
    appendEvent(entry.streamId, 'error', `Failed to start ffmpeg: ${err.message}`);
    if (entry.proc !== proc) return;
    entry.proc = null;
    handleExit(entry, null, err.message, () => void spawnProcess(entry));
  });

  proc.on('exit', (code) => {
    if (proc.pid) unregisterChild(proc.pid);
    if (entry.proc !== proc) return;
    entry.proc = null;
    handleExit(entry, code, null, () => void spawnProcess(entry));
  });

  if (entry.healthTimer) clearTimeout(entry.healthTimer);
  entry.healthTimer = setTimeout(() => {
    entry.healthTimer = null;
    if (entry.proc === proc) registry.patchRuntime(entry.streamId, { retries: 0 });
  }, HEALTH_RESET_MS);
}

/** Stops a stream: cancels pending restarts, kills the process tree, waits (bounded) for exit. */
export async function stop(streamId: string): Promise<void> {
  const entry = managed.get(streamId);
  if (!entry) {
    registry.patchRuntime(streamId, { pid: null, ready: false });
    return;
  }

  entry.manualStop = true;
  if (entry.restartTimer) {
    clearTimeout(entry.restartTimer);
    entry.restartTimer = null;
  }
  if (entry.healthTimer) {
    clearTimeout(entry.healthTimer);
    entry.healthTimer = null;
  }

  const proc = entry.proc;
  if (proc?.pid) {
    const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()));
    await killTree(proc.pid);
    await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, STOP_EXIT_WAIT_MS))]);
  }

  entry.proc = null;
  registry.patchRuntime(streamId, { pid: null, ready: false });
}

/** Stops every managed process — used on shutdown to guarantee zero orphans. */
export async function stopAll(): Promise<void> {
  await Promise.all([...managed.keys()].map((id) => stop(id)));
}

/**
 * Drops a stream's in-memory tracking entry entirely (unlike `stop()`, which
 * only stops the process but keeps the entry for a future `start()`) — used
 * on stream delete so the `managed` map doesn't grow forever across the
 * app's lifetime (review finding M3). Caller must have already `stop()`ped
 * the stream; a live `proc` is left untouched (never force-orphaned) rather
 * than silently untracked.
 */
export function removeManaged(streamId: string): void {
  const entry = managed.get(streamId);
  if (entry?.proc) return;
  managed.delete(streamId);
}

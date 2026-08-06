import type { DesiredState, RuntimeDto, SourceType, StreamStatus } from '@shared/stream-types';
import { MAX_RETRIES } from '../utils/backoff';

/** How long a file stream may sit in STARTING (process alive, mediamtx not yet `ready`) before it's ERROR. */
const STARTING_GRACE_MS = 20_000;

/** In-memory-only runtime state for one stream. Never persisted — DB only stores `desired_state`. */
export interface RuntimeState {
  streamId: string;
  pid: number | null;
  retries: number;
  startedAt: number | null;
  lastExitCode: number | null;
  lastError: string | null;
  readers: number;
  ready: boolean;
  ffmpegHealthySince: number | null;
  /** External streams only: last `addPath` attempt was rejected by MediaMTX and never recovered. */
  registerFailed: boolean;
  /** Set by the status poller when MediaMTX has been unreachable for 3+ consecutive polls. */
  mediamtxDown: boolean;
}

/** Minimal stream shape `deriveStatus`/`toRuntimeDto` need — decoupled from the full DB row for testability. */
export interface StatusDerivationContext {
  sourceType: SourceType;
  desiredState: DesiredState;
  loop: boolean;
  /** File streams armed as MediaMTX runOnDemand paths — no app-side process; status follows `ready` like an external stream. */
  runOnDemand?: boolean;
}

function createDefaultRuntimeState(streamId: string): RuntimeState {
  return {
    streamId,
    pid: null,
    retries: 0,
    startedAt: null,
    lastExitCode: null,
    lastError: null,
    readers: 0,
    ready: false,
    ffmpegHealthySince: null,
    registerFailed: false,
    mediamtxDown: false,
  };
}

const runtimes = new Map<string, RuntimeState>();

export function getRuntime(streamId: string): RuntimeState | undefined {
  return runtimes.get(streamId);
}

function ensureRuntime(streamId: string): RuntimeState {
  let rt = runtimes.get(streamId);
  if (!rt) {
    rt = createDefaultRuntimeState(streamId);
    runtimes.set(streamId, rt);
  }
  return rt;
}

/** Merges `patch` into the stream's runtime state, creating a default entry first if needed. */
export function patchRuntime(streamId: string, patch: Partial<Omit<RuntimeState, 'streamId'>>): RuntimeState {
  const rt = ensureRuntime(streamId);
  Object.assign(rt, patch);
  return rt;
}

export function removeRuntime(streamId: string): void {
  runtimes.delete(streamId);
}

export function allRuntimeIds(): string[] {
  return [...runtimes.keys()];
}

/**
 * Derives the user-facing `StreamStatus` from runtime state + stream config.
 * Pure — the sole source of truth for status semantics (see phase-03 spec
 * "Status derivation" table). `runtime` may be `undefined` for a stream that
 * has never run in this process's lifetime (treated as fully idle).
 */
export function deriveStatus(runtime: RuntimeState | undefined, stream: StatusDerivationContext, now: number): StreamStatus {
  const rt = runtime ?? createDefaultRuntimeState('');

  if (stream.desiredState === 'stopped') return 'STOPPED';
  if (rt.mediamtxDown) return 'ERROR';

  if (stream.sourceType === 'external') {
    if (rt.registerFailed) return 'ERROR';
    return rt.ready ? 'RUNNING' : 'WAITING';
  }

  // On-demand file stream: MediaMTX owns the ffmpeg process, so pid/retries
  // are meaningless — WAITING means "armed, no viewer yet", exactly like an
  // external stream awaiting its publisher. The pid/retries guards cover the
  // unsafe-token fallback case, where the app DID spawn its own always-on
  // ffmpeg despite the flag: a live or crash-looping fallback process must
  // use the normal file-source rules (STARTING/ERROR), never read as a
  // healthy armed WAITING (review M4).
  if (stream.runOnDemand && rt.pid === null && rt.retries === 0 && rt.lastExitCode === null) {
    return rt.ready ? 'RUNNING' : 'WAITING';
  }

  // file source
  if (rt.pid === null) {
    if (rt.retries > MAX_RETRIES) return 'ERROR';
    if (rt.lastExitCode === 0 && !stream.loop) return 'STOPPED';
    return 'STARTING'; // spawning, or waiting on a scheduled backoff restart
  }

  if (rt.ready) return 'RUNNING';
  const spawnedAt = rt.startedAt ?? now;
  return now - spawnedAt > STARTING_GRACE_MS ? 'ERROR' : 'STARTING';
}

/** Maps runtime state + derived status into the wire DTO used by action responses and SSE. */
export function toRuntimeDto(streamId: string, runtime: RuntimeState | undefined, stream: StatusDerivationContext, now: number): RuntimeDto {
  const rt = runtime ?? createDefaultRuntimeState(streamId);
  return {
    id: streamId,
    status: deriveStatus(runtime, stream, now),
    readers: rt.readers,
    pid: rt.pid,
    retries: rt.retries,
    startedAt: rt.startedAt,
    lastExitCode: rt.lastExitCode,
    lastError: rt.lastError,
  };
}

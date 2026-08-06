import type { Stream } from '../db/schema';
import { eventBus } from '../events/event-bus';
import { append as appendEvent } from '../events/stream-event-log';
import { MAX_RETRIES, nextDelayMs } from '../utils/backoff';
import * as registry from './stream-runtime-registry';

/** Mirrors `ManagedStream` in ffmpeg-process-manager.ts — kept minimal to avoid a circular type import. */
export interface ExitHandlerEntry {
  streamId: string;
  stream: Stream;
  manualStop: boolean;
  restartTimer: NodeJS.Timeout | null;
  healthTimer: NodeJS.Timeout | null;
}

/**
 * Decides what happens after an ffmpeg process (or spawn attempt) ends:
 * manual stop → done; clean EOF with loop off → natural STOPPED (no
 * restart); otherwise → exponential-backoff restart via `respawn`, up to
 * `MAX_RETRIES`, after which the stream is left in ERROR.
 */
export function handleExit(
  entry: ExitHandlerEntry,
  code: number | null,
  spawnErrorMessage: string | null,
  respawn: () => void,
): void {
  if (entry.healthTimer) {
    clearTimeout(entry.healthTimer);
    entry.healthTimer = null;
  }

  registry.patchRuntime(entry.streamId, { pid: null, lastExitCode: code, ready: false, lastError: spawnErrorMessage });

  if (entry.manualStop) {
    appendEvent(entry.streamId, 'info', 'Stream stopped');
    return;
  }

  if (code === 0 && !entry.stream.loop) {
    appendEvent(entry.streamId, 'info', 'Stream ended (end of file, loop disabled)');
    eventBus.emit('natural-stop', { streamId: entry.streamId });
    return;
  }

  const retries = (registry.getRuntime(entry.streamId)?.retries ?? 0) + 1;
  registry.patchRuntime(entry.streamId, { retries });

  if (retries > MAX_RETRIES) {
    appendEvent(entry.streamId, 'error', `Exceeded max restart attempts (${MAX_RETRIES}); giving up`);
    return;
  }

  const delay = nextDelayMs(retries - 1);
  appendEvent(
    entry.streamId,
    'warn',
    `ffmpeg exited (code ${code ?? 'spawn error'}); restarting in ${delay}ms (attempt ${retries}/${MAX_RETRIES})`,
  );
  entry.restartTimer = setTimeout(() => {
    entry.restartTimer = null;
    respawn();
  }, delay);
}

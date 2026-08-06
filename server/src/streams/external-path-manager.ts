import type { Stream } from '../db/schema';
import { append as appendEvent } from '../events/stream-event-log';
import { addPath, deletePath } from '../mediamtx/control-api-client';
import * as registry from './stream-runtime-registry';

/**
 * Registers an external-publisher stream's path on MediaMTX. On failure,
 * marks the runtime `registerFailed` (so `deriveStatus` reports ERROR) and
 * rethrows — the caller (stream-service) surfaces this to the API response.
 */
export async function registerExternalPath(stream: Stream): Promise<void> {
  try {
    await addPath(stream.path, { source: 'publisher' });
    registry.patchRuntime(stream.id, { registerFailed: false, startedAt: Date.now(), lastError: null });
    appendEvent(stream.id, 'info', `Path "${stream.path}" registered on MediaMTX, awaiting publisher`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    registry.patchRuntime(stream.id, { registerFailed: true, lastError: message });
    appendEvent(stream.id, 'error', `Failed to register path "${stream.path}": ${message}`);
    throw err;
  }
}

/** Removes an external-publisher stream's path from MediaMTX. 404 (already gone) is a no-op success. */
export async function unregisterExternalPath(stream: Stream): Promise<void> {
  await deletePath(stream.path);
  registry.patchRuntime(stream.id, { registerFailed: false, pid: null, ready: false, readers: 0 });
  appendEvent(stream.id, 'info', `Path "${stream.path}" unregistered from MediaMTX`);
}

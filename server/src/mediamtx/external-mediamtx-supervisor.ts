import { eventBus } from '../events/event-bus';
import { logger } from '../utils/logger';
import { listPaths } from './control-api-client';
import type { MediamtxSupervisor } from './process-supervisor';

const log = logger.child('[mediamtx-external]');

const READY_POLL_INTERVAL_MS = 500;
const READY_POLL_MAX_ATTEMPTS = 20; // ~10s total

/**
 * Stand-in `MediamtxSupervisor` for unmanaged mode (`MEDIAMTX_MANAGED=0`,
 * e.g. Docker Compose where mediamtx runs as its own service/container).
 * The app does not own this process's lifecycle: `start()` only confirms
 * the Control API is reachable before boot continues (same fail-fast intent
 * as the managed supervisor's crash-window check); `stop()` is a no-op —
 * compose/orchestrator manages the mediamtx container independently.
 * Ongoing reachability is tracked via the status-poller's existing
 * `system` up/down bus events, which already poll `listPaths()` every tick.
 */
export function createExternalMediamtxSupervisor(): MediamtxSupervisor {
  let reachable = false;

  eventBus.on('system', (payload) => {
    reachable = payload.mediamtx === 'up';
  });

  async function start(): Promise<void> {
    for (let attempt = 0; attempt < READY_POLL_MAX_ATTEMPTS; attempt += 1) {
      try {
        await listPaths();
        reachable = true;
        log.info('external MediaMTX Control API reachable');
        return;
      } catch (err) {
        log.warn(`external MediaMTX not yet reachable (attempt ${attempt + 1}/${READY_POLL_MAX_ATTEMPTS}): ${String(err)}`);
        await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL_MS));
      }
    }
    throw new Error(
      `External MediaMTX Control API not reachable after ${(READY_POLL_MAX_ATTEMPTS * READY_POLL_INTERVAL_MS) / 1000}s. ` +
        'Check MEDIAMTX_API_URL and that the mediamtx service is up.',
    );
  }

  return {
    start,
    stop: async () => undefined,
    isRunning: () => reachable,
    isDegraded: () => false,
    version: () => null,
  };
}

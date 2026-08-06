import type { StreamStatus } from '@shared/stream-types';
import { env } from '../config/env';
import { db } from '../db/client';
import { streams } from '../db/schema';
import { eventBus } from '../events/event-bus';
import { addPath, listPaths } from '../mediamtx/control-api-client';
import { logger } from '../utils/logger';
import { deriveStatus, patchRuntime, getRuntime, toRuntimeDto } from './stream-runtime-registry';
import { reconcileAfterMediamtxRecovery } from './stream-actions';

const log = logger.child('[status-poller]');

/** Consecutive failed `listPaths()` calls before the whole app is treated as "MediaMTX down". */
const DOWN_THRESHOLD = 3;
/** Throttle for re-adding a missing external path — avoids hammering the control API every tick. */
const EXTERNAL_REREGISTER_THROTTLE_MS = 5000;

let timer: NodeJS.Timeout | null = null;
let inFlight = false;
let consecutiveFailures = 0;
let systemUp = true;
let lastStatuses = new Map<string, StreamStatus>();
const lastExternalReregisterAttempt = new Map<string, number>();

async function tick(): Promise<void> {
  if (inFlight) return;
  inFlight = true;

  try {
    const rows = await db.select().from(streams);

    let pathItems: Awaited<ReturnType<typeof listPaths>> = [];
    let down = false;
    try {
      pathItems = await listPaths();
      consecutiveFailures = 0;
    } catch (err) {
      consecutiveFailures += 1;
      down = consecutiveFailures >= DOWN_THRESHOLD;
      log.warn(`listPaths failed (${consecutiveFailures}/${DOWN_THRESHOLD}): ${String(err)}`);
    }

    if (down !== !systemUp) {
      systemUp = !down;
      eventBus.emit('system', { mediamtx: systemUp ? 'up' : 'down' });
      log.info(`MediaMTX control API ${systemUp ? 'recovered' : 'unreachable'}`);
      if (systemUp) {
        // Re-add paths lost when MediaMTX itself restarted (config only persists `paths: {}`)
        // and give any stream that fell into ERROR while it was down a fresh start attempt.
        reconcileAfterMediamtxRecovery().catch((err) => log.error(`post-recovery reconcile failed: ${String(err)}`));
      }
    }

    const pathByName = new Map(pathItems.map((p) => [p.name, p]));
    const now = Date.now();
    const nextStatuses = new Map<string, StreamStatus>();

    for (const row of rows) {
      const pathInfo = pathByName.get(row.path);

      // External streams have no ffmpeg process of their own to retry/re-register on a
      // MediaMTX path loss (config only persists `paths: {}` across a MediaMTX restart) —
      // file streams self-heal via ffmpeg-process-manager's per-spawn-attempt registration,
      // but an external stream just sits at WAITING forever unless we notice and re-add it.
      if (!down && row.sourceType === 'external' && row.desiredState === 'running' && !pathInfo) {
        const lastAttempt = lastExternalReregisterAttempt.get(row.id) ?? 0;
        if (now - lastAttempt > EXTERNAL_REREGISTER_THROTTLE_MS) {
          lastExternalReregisterAttempt.set(row.id, now);
          addPath(row.path, { source: 'publisher' })
            .then(() => log.info(`re-registered missing external path "${row.path}"`))
            .catch((err) => log.warn(`failed to re-register missing external path "${row.path}": ${String(err)}`));
        }
      }

      patchRuntime(row.id, {
        ready: pathInfo?.ready ?? false,
        readers: pathInfo?.readers.length ?? 0,
        mediamtxDown: down,
      });

      const context = { sourceType: row.sourceType, desiredState: row.desiredState, loop: row.loop, runOnDemand: row.runOnDemand };
      const runtime = getRuntime(row.id);
      const status = deriveStatus(runtime, context, now);
      nextStatuses.set(row.id, status);

      if (lastStatuses.get(row.id) !== status) {
        eventBus.emit('stream-state', toRuntimeDto(row.id, runtime, context, now));
      }
    }
    lastStatuses = nextStatuses;
  } catch (err) {
    log.error(`poll tick failed: ${String(err)}`);
  } finally {
    inFlight = false;
  }
}

/** Starts the 1s poller. Idempotent — a second call while already running is a no-op. */
export function startPoller(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), env.POLL_INTERVAL_MS);
  void tick();
}

export function stopPoller(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

/**
 * Drops a deleted stream's throttle-timestamp entry — otherwise
 * `lastExternalReregisterAttempt` (and `lastStatuses`) grow forever across
 * the app's lifetime, one entry per stream ever created (review finding M3).
 */
export function removeStreamTracking(streamId: string): void {
  lastExternalReregisterAttempt.delete(streamId);
  lastStatuses.delete(streamId);
}

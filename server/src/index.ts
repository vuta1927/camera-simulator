import { buildApp } from './app';
import { env } from './config/env';
import './db/client';
import { runMigrations } from './db/migrate';
import { verifyBinaries } from './media/ffmpeg-binaries';
import { resolveMediamtxBinary } from './mediamtx/binary-resolver';
import { writeMediamtxConfig } from './mediamtx/config-generator';
import { createExternalMediamtxSupervisor } from './mediamtx/external-mediamtx-supervisor';
import { createMediamtxSupervisor, type MediamtxSupervisor } from './mediamtx/process-supervisor';
import { reconcileOnBoot } from './streams/stream-actions';
import { stopAll } from './streams/ffmpeg-process-manager';
import { stopAll as stopAllPreviews } from './streams/whep-preview-manager';
import { startPoller, stopPoller } from './streams/status-poller';
import { ensureDirs, sweepTmp } from './utils/file-paths';
import { killAllRegistered } from './utils/process-kill';
import { logger } from './utils/logger';

const log = logger.child('[boot]');

const STALE_TMP_MAX_AGE_MS = 60 * 60 * 1000; // 1h

async function main(): Promise<void> {
  ensureDirs();
  await sweepTmp(STALE_TMP_MAX_AGE_MS);

  runMigrations();
  verifyBinaries();

  // Managed (default, native dev): this process owns the mediamtx binary —
  // resolve it, write its config, spawn + supervise it. Unmanaged (Docker
  // Compose, MEDIAMTX_MANAGED=0): mediamtx runs as its own service; this
  // process only confirms its Control API is reachable (MEDIAMTX_API_URL).
  let mediamtx: MediamtxSupervisor;
  if (env.MEDIAMTX_MANAGED === '1') {
    const binaryPath = resolveMediamtxBinary();
    writeMediamtxConfig(env.mediamtxConfigPath, env);
    mediamtx = createMediamtxSupervisor(binaryPath, env.mediamtxConfigPath);
  } else {
    mediamtx = createExternalMediamtxSupervisor();
  }
  await mediamtx.start();

  await reconcileOnBoot();
  startPoller();

  const app = await buildApp({ mediamtx });
  await app.listen({ port: env.PORT, host: env.HOST });
  log.info(`listening on http://${env.HOST}:${env.PORT}`);

  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`received ${signal}, shutting down...`);
    try {
      await app.close();
      stopPoller();
      await stopAllPreviews();
      await stopAll();
      await mediamtx.stop();
      await killAllRegistered();
    } catch (err) {
      log.error(`error during shutdown: ${String(err)}`);
    } finally {
      process.exit(0);
    }
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('uncaughtException', (err) => {
    log.error(`uncaught exception: ${String(err)}`);
    void shutdown('uncaughtException');
  });
}

main().catch((err) => {
  log.error(`fatal boot error: ${String(err instanceof Error ? err.stack ?? err.message : err)}`);
  process.exit(1);
});

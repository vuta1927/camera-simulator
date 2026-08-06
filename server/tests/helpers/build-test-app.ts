import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { MediamtxSupervisor } from '../../src/mediamtx/process-supervisor';
import { startMediamtxStub, type MediamtxStubServer } from './mediamtx-stub-server';

export interface TestApp {
  app: FastifyInstance;
  dataDir: string;
  mediamtx: MediamtxStubServer;
  close(): Promise<void>;
}

export interface BuildTestAppOptions {
  /** Overrides `MAX_CONCURRENT_TRANSCODES` for fast limit tests. Default: 10 (effectively unlimited). */
  maxConcurrentTranscodes?: number;
  /** Overrides `TRANSCODE_LIMIT_POLICY`. Default: `warn` (matches production default). */
  transcodeLimitPolicy?: 'warn' | 'reject';
  /** Starts the real 1-tick status-poller so SSE `stream-state` diffs actually fire. Off by default. */
  withPoller?: boolean;
  /** Poll interval when `withPoller` is set — kept short so tests don't wait a full second per tick. */
  pollIntervalMs?: number;
}

function fakeMediamtxSupervisor(): MediamtxSupervisor {
  // The MediaMTX *process* supervisor is already an injected `app.deps` in
  // production (phase-03) — tests just need something satisfying the
  // interface, since the real Control API calls go through the HTTP stub.
  return {
    start: async () => undefined,
    stop: async () => undefined,
    isRunning: () => true,
    isDegraded: () => false,
    version: () => 'stub',
  };
}

/**
 * Builds a real Fastify app against a temp SQLite DB + a local MediaMTX
 * Control API stub — no `vi.mock`, only real modules pointed at fake
 * infrastructure via the app's existing env-var seams (`DATA_DIR`,
 * `MEDIAMTX_API_PORT`). One call per test file — `vitest.config.mts` sets
 * `isolate: true` so each file's module registry (and thus its `env`/`db`
 * singletons) is independent.
 */
export async function buildTestApp(options: BuildTestAppOptions = {}): Promise<TestApp> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-sim-app-'));
  const mediamtx = await startMediamtxStub();

  process.env.DATA_DIR = dataDir;
  process.env.NODE_ENV = 'test';
  process.env.MEDIAMTX_API_PORT = String(mediamtx.port);
  process.env.MAX_CONCURRENT_TRANSCODES = String(options.maxConcurrentTranscodes ?? 10);
  process.env.TRANSCODE_LIMIT_POLICY = options.transcodeLimitPolicy ?? 'warn';
  process.env.POLL_INTERVAL_MS = String(options.pollIntervalMs ?? 75);
  process.env.WHEP_PREVIEW_START_DELAY_MS = '50'; // keep preview-spawn waits fast in tests

  const { runMigrations } = await import('../../src/db/migrate');
  runMigrations();

  const { ensureDirs } = await import('../../src/utils/file-paths');
  ensureDirs(); // uploadsDir + tmpDir — normally done by index.ts's boot sequence

  const { buildApp } = await import('../../src/app');
  const app = await buildApp({ mediamtx: fakeMediamtxSupervisor() });

  let pollerStarted = false;
  if (options.withPoller) {
    const { startPoller } = await import('../../src/streams/status-poller');
    startPoller();
    pollerStarted = true;
  }

  return {
    app,
    dataDir,
    mediamtx,
    async close() {
      if (pollerStarted) {
        const { stopPoller } = await import('../../src/streams/status-poller');
        stopPoller();
      }
      const { stopAll, resetSpawnImplForTests } = await import('../../src/streams/ffmpeg-process-manager');
      await stopAll();
      resetSpawnImplForTests();
      const previewManager = await import('../../src/streams/whep-preview-manager');
      await previewManager.stopAll();
      previewManager.resetSpawnImplForTests();
      await app.close();
      await mediamtx.close();
      const { sqlite } = await import('../../src/db/client');
      sqlite.close(); // releases the WAL file handle so the temp dir below can actually be removed on Windows
      try {
        fs.rmSync(dataDir, { recursive: true, force: true });
      } catch {
        // best-effort — a lingering temp dir is harmless
      }
    },
  };
}

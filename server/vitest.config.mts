import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Smoke tests (real MediaMTX binary) are opt-in via `SMOKE=1` — they boot a
 * real process and are excluded from the default `npm test` run, which must
 * stay fast/deterministic/network-free per phase-06 requirements.
 */
const smokeEnabled = process.env.SMOKE === '1';

// Jenkins (and most CI systems) set CI=true by convention -- this codebase
// already relies on that elsewhere (ffmpeg-static's installer skips its
// progress bar under `process.env.CI`). Vitest's `threads` pool otherwise
// spawns workers up to the CPU count Node.js reports, which starves
// `beforeAll` hooks (each spins up a full Fastify app + SQLite DB) on a
// small/shared CI VM -- observed hook timeouts (20-30s) on a run where
// wall-clock was 90s but cumulative test time was 400s, i.e. ~13 test files
// contending for very few real cores. Local dev keeps full parallelism.
const isCI = process.env.CI === 'true' || process.env.CI === '1';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(dirname, '../shared/src'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'tests/unit/**/*.test.ts',
      'tests/integration/**/*.test.ts',
      ...(smokeEnabled ? ['tests/smoke/**/*.smoke.test.ts'] : []),
    ],
    testTimeout: 15000,
    hookTimeout: isCI ? 45000 : 20000,
    pool: 'threads',
    // Vitest 4: poolOptions.threads.maxThreads was removed, maxWorkers is
    // the top-level replacement (applies regardless of pool type).
    maxWorkers: isCI ? 2 : undefined,
    // Each test file gets its own module registry so per-file env vars
    // (DATA_DIR, MEDIAMTX_API_PORT, ...) set in build-test-app.ts never leak
    // into another file's already-cached `config/env`/`db/client`.
    isolate: true,
    setupFiles: ['tests/helpers/vitest-setup-env.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
    },
  },
});

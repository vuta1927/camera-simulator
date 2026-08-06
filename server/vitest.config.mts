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
    hookTimeout: 20000,
    pool: 'threads',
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

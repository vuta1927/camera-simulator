import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Minimal node-environment runner for the web workspace's PURE modules only
 * (theme-storage, whep-player-hints) — no jsdom, no testing-library, no
 * component tests (phase-04 decision: a DOM test stack for two pure modules
 * is disproportionate).
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(dirname, 'src'),
      '@shared': path.resolve(dirname, '../shared/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
});

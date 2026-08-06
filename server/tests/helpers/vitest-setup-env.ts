import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

/**
 * Runs once per isolated test-file module registry, before that file's own
 * imports are evaluated (standard `setupFiles` ordering). Points `DATA_DIR`
 * at a throwaway temp dir so that ANY test — even a "pure function" unit
 * test whose target module transitively imports `db/client.ts` (which opens
 * `better-sqlite3` as an import-time side effect) — never touches the real
 * dev `data/app.db`. Integration test files that need a fresh DB per suite
 * override `DATA_DIR` again themselves (see `helpers/build-test-app.ts`)
 * before their own first app-module import; this is just the safety floor.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-sim-test-'));
process.env.DATA_DIR = dir;
process.env.NODE_ENV = 'test';

afterAll(() => {
  // Best-effort: better-sqlite3 may still hold the WAL file handle open on
  // Windows when a test only imported a module transitively (never closed
  // it) — leftover OS temp dirs are harmless and swept by the OS/CI runner.
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore — best-effort cleanup only
  }
});

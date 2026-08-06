import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env';

const BIN_NAME = process.platform === 'win32' ? 'mediamtx.exe' : 'mediamtx';

/**
 * Resolves the mediamtx binary path in priority order:
 * 1. `MEDIAMTX_PATH` env override
 * 2. `bin/mediamtx(.exe)` (populated by `npm run setup`)
 * 3. A `mediamtx` executable on PATH
 *
 * Throws an actionable error if none are found.
 */
export function resolveMediamtxBinary(): string {
  if (env.MEDIAMTX_PATH) {
    if (!fs.existsSync(env.MEDIAMTX_PATH)) {
      throw new Error(
        `MEDIAMTX_PATH is set to "${env.MEDIAMTX_PATH}" but that file does not exist.`,
      );
    }
    return env.MEDIAMTX_PATH;
  }

  const bundled = path.join(env.binDir, BIN_NAME);
  if (fs.existsSync(bundled)) {
    return bundled;
  }

  const fromPath = findOnPath(BIN_NAME);
  if (fromPath) {
    return fromPath;
  }

  throw new Error(
    `mediamtx binary not found. Run "npm run setup" to download it, or set MEDIAMTX_PATH to an existing binary.`,
  );
}

function findOnPath(binName: string): string | null {
  const pathEnv = process.env.PATH ?? process.env.Path ?? '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, binName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

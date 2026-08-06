import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Walks up from `startDir` looking for the monorepo root package.json
 * (identified by its `workspaces` field). Deliberately not a fixed
 * `__dirname` depth-count: esbuild bundles the whole server into a single
 * `dist/index.js`, so every source file's `__dirname` collapses to the same
 * bundle directory at runtime, which differs from the `tsx`-run `src/`
 * layout used in dev.
 */
function findRepoRoot(startDir: string): string {
  let dir = startDir;
  for (let i = 0; i < 10; i += 1) {
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { workspaces?: unknown };
        if (Array.isArray(pkg.workspaces)) return dir;
      } catch {
        // malformed package.json — keep walking up
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Could not locate the monorepo root (workspaces package.json) starting from ${startDir}`);
}

export const REPO_ROOT = findRepoRoot(__dirname);

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
  PUBLIC_HOST: z.string().min(1).default('127.0.0.1'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  RTSP_PORT: z.coerce.number().int().positive().default(8554),
  MEDIAMTX_API_PORT: z.coerce.number().int().positive().default(9997),
  WEBRTC_PORT: z.coerce.number().int().positive().default(8889),
  MEDIAMTX_PATH: z.string().optional(),

  /** `1` (default): this process spawns/supervises its own mediamtx binary (native dev). `0`: mediamtx runs as a separate process/service (Docker Compose) — no spawn, no config file write; `MEDIAMTX_API_URL` must point at it. */
  MEDIAMTX_MANAGED: z.enum(['0', '1']).default('1'),
  /** Full base URL override for the MediaMTX Control API, used only when `MEDIAMTX_MANAGED=0` (e.g. `http://mediamtx:9997` inside Docker Compose). Ignored in managed mode, which always targets `127.0.0.1:MEDIAMTX_API_PORT`. */
  MEDIAMTX_API_URL: z.string().url().optional(),

  /** `1` enables the same-origin `/whep/*` reverse proxy (CORS fallback for the WebRTC preview). */
  WHEP_PROXY: z.enum(['0', '1']).default('0'),

  FFMPEG_PATH: z.string().optional(),
  FFPROBE_PATH: z.string().optional(),

  DATA_DIR: z.string().min(1).default('./data'),

  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(2147483648),
  MAX_CONCURRENT_TRANSCODES: z.coerce.number().int().positive().default(4),
  /** What happens when a transcode start would exceed the limit: `warn` (default) proceeds + logs a warn stream event; `reject` returns 409. */
  TRANSCODE_LIMIT_POLICY: z.enum(['warn', 'reject']).default('warn'),
  /** How long MediaMTX keeps an on-demand ffmpeg alive after the last viewer disconnects. */
  ON_DEMAND_GRACE_MS: z.coerce.number().int().positive().default(10000),
  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1000),
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

const raw = loadEnv();

const dataDir = path.resolve(REPO_ROOT, raw.DATA_DIR);

export const env = {
  ...raw,
  repoRoot: REPO_ROOT,
  dataDir,
  uploadsDir: path.join(dataDir, 'uploads'),
  dbPath: path.join(dataDir, 'app.db'),
  mediamtxConfigPath: path.join(dataDir, 'mediamtx.yml'),
  binDir: path.join(REPO_ROOT, 'bin'),
};

export type Env = typeof env;

import type { SpawnOptions } from 'node:child_process';

/**
 * `killTree` (`../utils/process-kill.ts`) kills POSIX children via
 * `process.kill(-pid, ...)` — a process-*group* kill, which only finds a
 * group to kill if the child was actually made its own group leader.
 * Without `detached: true` the ffmpeg child shares this process's pgid, so
 * `-pid` resolves to no such group (`ESRCH`, silently swallowed) and
 * `stop()` reports success while ffmpeg keeps running/publishing — the
 * primary deployment target (Docker, Linux) never actually stopped a stream
 * (code review finding C1). Windows kills via `taskkill /T`, which needs no
 * such flag. Mirrors `mediamtx/process-supervisor.ts`'s
 * `detached: process.platform !== 'win32'` for the mediamtx child.
 *
 * Pure — takes `platform` as a parameter (defaulting to the real one) so
 * the regression test can exercise both branches on a single CI runner
 * without actually changing OS.
 */
export function buildFfmpegSpawnOptions(platform: NodeJS.Platform = process.platform): SpawnOptions {
  return { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], detached: platform !== 'win32' };
}

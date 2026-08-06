import { spawn } from 'node:child_process';
import type { SpawnFn } from '../../src/streams/ffmpeg-process-manager';

/**
 * Real-process fake for `ffmpeg-process-manager`'s spawn seam
 * (`setSpawnImplForTests`): ignores the ffmpeg binary path/args entirely and
 * spawns a trivial long-lived Node child instead. Genuinely real PID/exit/
 * kill semantics — `taskkill`/`SIGINT` really terminate it — only the
 * payload is fake, never the OS process boundary itself.
 */
export function createFakeFfmpegSpawn(): SpawnFn {
  return (_command, _args, options) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000);'], options);
}

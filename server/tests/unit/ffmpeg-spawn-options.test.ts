import { describe, expect, it } from 'vitest';
import { buildFfmpegSpawnOptions } from '../../src/streams/ffmpeg-spawn-options';

/**
 * Regression test for review finding C1: ffmpeg was spawned without
 * `detached: true`, so `killTree`'s POSIX process-*group* kill
 * (`process.kill(-pid, ...)`) resolved to no such group (ESRCH, silently
 * swallowed) and `stop()` never actually killed ffmpeg on Linux/Docker.
 * `platform` is parameterized so both branches are exercised on a single
 * CI runner regardless of its actual OS.
 */
describe('buildFfmpegSpawnOptions', () => {
  it.each(['linux', 'darwin'] as const)('sets detached: true on POSIX (%s) so killTree can process-group-kill it', (platform) => {
    expect(buildFfmpegSpawnOptions(platform).detached).toBe(true);
  });

  it('sets detached: false on win32 — taskkill /T needs no process group', () => {
    expect(buildFfmpegSpawnOptions('win32').detached).toBe(false);
  });

  it('always hides the console window and pipes stderr only', () => {
    const opts = buildFfmpegSpawnOptions('linux');
    expect(opts.windowsHide).toBe(true);
    expect(opts.stdio).toEqual(['ignore', 'ignore', 'pipe']);
  });

  it('defaults to the real process.platform when called with no argument', () => {
    const opts = buildFfmpegSpawnOptions();
    expect(opts.detached).toBe(process.platform !== 'win32');
  });
});

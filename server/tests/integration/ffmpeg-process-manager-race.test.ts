import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../src/db/schema';
import type { SpawnFn } from '../../src/streams/ffmpeg-process-manager';
import { createFakeFfmpegSpawn } from '../helpers/fake-ffmpeg-spawn';

/**
 * Regression test for review finding M1: `stop()` on an entry whose
 * `spawnProcess` attempt is still mid-`await addPath(...)` (`proc` is still
 * `null`) returns immediately with nothing to kill; an immediate `start()`
 * right after resets `manualStop` back to `false`, which used to let that
 * first, now-stale, attempt pass its post-await guard and spawn a second
 * ffmpeg alongside the new attempt (`restartStream`'s stop-then-start
 * exercises exactly this sequence).
 *
 * `addPath` is mocked with a manually-resolved promise so both attempts'
 * await points can be driven in a fixed, deterministic order — real network
 * timing can't reliably reproduce this race on demand.
 */
let addPathResolvers: Array<() => void> = [];
vi.mock('../../src/mediamtx/control-api-client', () => ({
  addPath: vi.fn(() => new Promise<void>((resolve) => addPathResolvers.push(resolve))),
  resolveMediamtxAddress: vi.fn(() => Promise.resolve('127.0.0.1')),
}));

function makeStream(overrides: Partial<Stream> = {}): Stream {
  const now = Date.now();
  return {
    id: 'race-stream',
    name: 'Race',
    path: 'race-stream',
    sourceType: 'file',
    videoId: null,
    mode: 'copy',
    videoCodec: 'h264',
    fps: 25,
    bitrateKbps: 2500,
    width: null,
    height: null,
    gop: 50,
    preset: 'veryfast',
    audioMode: 'copy',
    audioBitrateKbps: null,
    loop: true,
    runOnDemand: false,
    whepPreviewTranscode: false,
    publishUser: null,
    publishPass: null,
    desiredState: 'stopped',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

let spawnCount = 0;
function countingFakeSpawn(): SpawnFn {
  const real = createFakeFfmpegSpawn();
  return (command, args, options) => {
    spawnCount += 1;
    return real(command, args, options);
  };
}

/**
 * Minimal `ChildProcess`-shaped fake driven entirely by hand (`.emit('exit',
 * ...)`) — used for the R1 test below, which needs to fire a process's exit
 * event at an arbitrary, test-controlled point *after* a newer process has
 * already been spawned. A real child process (even the trivial long-lived
 * one `createFakeFfmpegSpawn` uses) can't be told "exit now, but only after
 * I say so" without real OS timing. Deliberately `pid: undefined` — that
 * keeps `stop()`'s `killTree` branch (`if (proc?.pid) {...}`) a no-op, so
 * the test never has to fake real process-kill timing to reach the race
 * window it cares about.
 */
class FakeChildProcess extends EventEmitter {
  pid: number | undefined = undefined;
  stderr = null;
  kill(): boolean {
    return true;
  }
}

function handControlledFakeSpawn(created: FakeChildProcess[]): SpawnFn {
  return () => {
    const proc = new FakeChildProcess();
    created.push(proc);
    return proc as unknown as ChildProcess;
  };
}

beforeEach(() => {
  addPathResolvers = [];
  spawnCount = 0;
});

beforeAll(async () => {
  // `db/client.ts` opens the DB as an import-time side effect against
  // whatever `DATA_DIR` `tests/helpers/vitest-setup-env.ts` already pointed
  // it at (fresh temp dir per isolated test-file module registry) — just
  // needs migrating before `appendEvent`'s inserts (start/stop lifecycle
  // events) can succeed.
  const { runMigrations } = await import('../../src/db/migrate');
  runMigrations();
}, 20000);

afterAll(async () => {
  const { stopAll, resetSpawnImplForTests } = await import('../../src/streams/ffmpeg-process-manager');
  await stopAll();
  resetSpawnImplForTests();
});

describe('ffmpeg-process-manager — M1 stop/start generation race', () => {
  it('does not double-spawn when start() races an in-flight stop()/start() during addPath registration', async () => {
    const { start, stop, isRunning, setSpawnImplForTests } = await import('../../src/streams/ffmpeg-process-manager');
    setSpawnImplForTests(countingFakeSpawn());

    const stream = makeStream();
    // `handleExit`'s lifecycle events (`appendEvent`) insert into
    // `stream_events`, which FK-references `streams.id` — needs a real row
    // to satisfy that constraint, even though this test only exercises the
    // process-manager's in-memory state.
    const { db } = await import('../../src/db/client');
    const { streams } = await import('../../src/db/schema');
    db.insert(streams).values(stream).run();

    start(stream, '/fake/input.mp4');
    await vi.waitFor(() => expect(addPathResolvers.length).toBeGreaterThanOrEqual(1));

    // stop() while the first attempt is still mid-addPath: proc is null, so
    // this just flips manualStop and returns — nothing to kill yet.
    await stop(stream.id);

    // Immediate start() again: resets manualStop to false and bumps
    // generation, kicking off a second spawnProcess/addPath attempt.
    start(stream, '/fake/input.mp4');
    await vi.waitFor(() => expect(addPathResolvers.length).toBeGreaterThanOrEqual(2));

    // Resolve the stale (first) attempt, then the current (second) one, in
    // that order — the generation guard must bail the first and let only
    // the second actually spawn.
    addPathResolvers[0]?.();
    addPathResolvers[1]?.();

    await vi.waitFor(() => expect(isRunning(stream.id)).toBe(true));
    // Give a would-be erroneous second spawn a moment to happen if the
    // generation guard had failed to catch it.
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(spawnCount).toBe(1);

    await stop(stream.id);
  }, 15000);
});

describe('ffmpeg-process-manager — R1 stale-exit identity guard', () => {
  it("a stale process's late exit event does not clobber a newer process's tracking", async () => {
    const { start, stop, isRunning, setSpawnImplForTests } = await import('../../src/streams/ffmpeg-process-manager');
    const created: FakeChildProcess[] = [];
    setSpawnImplForTests(handControlledFakeSpawn(created));

    const stream = makeStream({ id: 'r1-stream', path: 'r1-stream' });
    const { db } = await import('../../src/db/client');
    const { streams } = await import('../../src/db/schema');
    db.insert(streams).values(stream).run();

    // Spawn A.
    start(stream, '/fake/input.mp4');
    await vi.waitFor(() => expect(addPathResolvers.length).toBeGreaterThanOrEqual(1));
    addPathResolvers[0]?.();
    await vi.waitFor(() => expect(isRunning(stream.id)).toBe(true));
    const procA = created[0];
    expect(procA).toBeDefined();

    // stop(): pid-less A means the `killTree` branch is skipped entirely
    // and `entry.proc` is nulled immediately — modeling "the kill signal
    // was sent, but A's real 'exit' hasn't fired yet" without needing to
    // fake real OS process-kill timing.
    await stop(stream.id);
    expect(isRunning(stream.id)).toBe(false);

    // start() again — spawns B; entry.proc now points at B.
    start(stream, '/fake/input.mp4');
    await vi.waitFor(() => expect(addPathResolvers.length).toBeGreaterThanOrEqual(2));
    addPathResolvers[1]?.();
    await vi.waitFor(() => expect(isRunning(stream.id)).toBe(true));
    const procB = created[1];
    expect(procB).toBeDefined();
    expect(procB).not.toBe(procA);

    // A's real exit finally arrives — after B is already the tracked proc.
    // Without the `entry.proc === proc` identity guard, this would null out
    // B's tracking and schedule a bogus respawn on top of an already-running B.
    procA?.emit('exit', 1);

    expect(isRunning(stream.id)).toBe(true);
    // Give a would-be bogus respawn (triggered by A's stale exit) a moment
    // to happen if the identity guard had failed to catch it.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(created.length).toBe(2); // no erroneous third spawn
    expect(isRunning(stream.id)).toBe(true); // B still tracked, not nulled by A's stale exit

    await stop(stream.id);
  }, 15000);
});

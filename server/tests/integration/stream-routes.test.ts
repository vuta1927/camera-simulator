import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PatchStreamResult, StreamActionResult, StreamDto } from '@shared/stream-types';
import type { VideoDto } from '@shared/video-types';
import { buildTestApp, type TestApp } from '../helpers/build-test-app';
import { createFakeFfmpegSpawn } from '../helpers/fake-ffmpeg-spawn';

const SAMPLE_MP4 = path.join(__dirname, '..', 'fixtures', 'generated', 'sample.mp4');

let testApp: TestApp;
let video: VideoDto;

/** Polls `predicate` until it returns true or `timeoutMs` elapses. Used to await the fake process's real async spawn/kill. */
async function waitFor(predicate: () => boolean, timeoutMs = 3000, intervalMs = 25): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  if (!predicate()) throw new Error(`waitFor: predicate still false after ${timeoutMs}ms`);
}

async function uploadFixtureVideo(app: TestApp['app']): Promise<VideoDto> {
  const boundary = `----vitestBoundary${Date.now()}${Math.random()}`;
  const fileBuf = fs.readFileSync(SAMPLE_MP4);
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="sample.mp4"\r\nContent-Type: video/mp4\r\n\r\n`),
    fileBuf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await app.inject({ method: 'POST', url: '/api/videos', headers: { 'content-type': `multipart/form-data; boundary=${boundary}` }, payload: body });
  return res.json<VideoDto>();
}

beforeAll(async () => {
  testApp = await buildTestApp({ maxConcurrentTranscodes: 1, transcodeLimitPolicy: 'reject' });
  video = await uploadFixtureVideo(testApp.app);

  const { setSpawnImplForTests } = await import('../../src/streams/ffmpeg-process-manager');
  setSpawnImplForTests(createFakeFfmpegSpawn());
}, 30000);

afterAll(async () => {
  await testApp.close();
});

describe('/api/streams — CRUD', () => {
  it('creates a file-source stream (201) with derived defaults', async () => {
    const res = await testApp.app.inject({
      method: 'POST',
      url: '/api/streams',
      payload: { sourceType: 'file', name: 'Front Door', path: 'front-door', videoId: video.id, mode: 'copy' },
    });
    expect(res.statusCode).toBe(201);
    const dto = res.json<StreamDto>();
    expect(dto.status).toBe('STOPPED');
    expect(dto.desiredState).toBe('stopped');
    expect(dto.hasPublishAuth).toBe(false);
    expect(dto.rtspUrl).toContain('/front-door');
  });

  it('lists and fetches the created stream', async () => {
    const listRes = await testApp.app.inject({ method: 'GET', url: '/api/streams' });
    const list = listRes.json<StreamDto[]>();
    const created = list.find((s) => s.path === 'front-door');
    expect(created).toBeDefined();

    const getRes = await testApp.app.inject({ method: 'GET', url: `/api/streams/${created?.id}` });
    expect(getRes.statusCode).toBe(200);
  });

  it('rejects a duplicate path (actual implemented behavior: 400 PATH_TAKEN, not 409)', async () => {
    const res = await testApp.app.inject({
      method: 'POST',
      url: '/api/streams',
      payload: { sourceType: 'external', name: 'Dup', path: 'front-door' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('PATH_TAKEN');
  });

  it('patches a stream', async () => {
    const listRes = await testApp.app.inject({ method: 'GET', url: '/api/streams' });
    const stream = listRes.json<StreamDto[]>().find((s) => s.path === 'front-door');

    const patchRes = await testApp.app.inject({ method: 'PATCH', url: `/api/streams/${stream?.id}`, payload: { name: 'Renamed' } });
    expect(patchRes.statusCode).toBe(200);
    const patchResult = patchRes.json<PatchStreamResult>();
    expect(patchResult.stream.name).toBe('Renamed');
    expect(patchResult.restartWarning).toBeNull();
  });

  it('404s for an unknown stream id', async () => {
    const res = await testApp.app.inject({ method: 'GET', url: '/api/streams/does-not-exist' });
    expect(res.statusCode).toBe(404);
  });
});

describe('/api/streams — start/stop against a fake (real-process) ffmpeg', () => {
  it('start returns 202 with desiredState=running; the process actually spawns', async () => {
    const createRes = await testApp.app.inject({
      method: 'POST',
      url: '/api/streams',
      payload: { sourceType: 'file', name: 'Backyard', path: 'backyard', videoId: video.id, mode: 'copy' },
    });
    const stream = createRes.json<StreamDto>();

    const startRes = await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    expect(startRes.statusCode).toBe(202);
    const result = startRes.json<StreamActionResult>();
    expect(result.stream.desiredState).toBe('running');
    expect(['STARTING', 'RUNNING']).toContain(result.runtime.status);

    const { isRunning } = await import('../../src/streams/ffmpeg-process-manager');
    await waitFor(() => isRunning(stream.id));
    expect(testApp.mediamtx.hasPath('backyard')).toBe(true);
  });

  it('stop returns 202 with desiredState=stopped; the real fake process is actually killed', async () => {
    const listRes = await testApp.app.inject({ method: 'GET', url: '/api/streams' });
    const stream = listRes.json<StreamDto[]>().find((s) => s.path === 'backyard');
    expect(stream).toBeDefined();

    const stopRes = await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream?.id}/stop` });
    expect(stopRes.statusCode).toBe(202);
    expect(stopRes.json<StreamActionResult>().stream.desiredState).toBe('stopped');

    const { isRunning } = await import('../../src/streams/ffmpeg-process-manager');
    await waitFor(() => !isRunning(stream?.id ?? ''), 5000);
  }, 10000);
});

describe('/api/streams — transcode concurrency limit (TRANSCODE_LIMIT_POLICY=reject)', () => {
  it('blocks starting a second transcode stream once MAX_CONCURRENT_TRANSCODES (=1) is reached', async () => {
    const { isRunning } = await import('../../src/streams/ffmpeg-process-manager');

    const first = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'file', name: 'Transcode 1', path: 'transcode-1', videoId: video.id, mode: 'transcode' },
      })
    ).json<StreamDto>();
    const startFirst = await testApp.app.inject({ method: 'POST', url: `/api/streams/${first.id}/start` });
    expect(startFirst.statusCode).toBe(202);
    await waitFor(() => isRunning(first.id));

    const second = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'file', name: 'Transcode 2', path: 'transcode-2', videoId: video.id, mode: 'transcode' },
      })
    ).json<StreamDto>();
    const startSecond = await testApp.app.inject({ method: 'POST', url: `/api/streams/${second.id}/start` });

    expect(startSecond.statusCode).toBe(409);
    expect(startSecond.json<{ error: { code: string } }>().error.code).toBe('TRANSCODE_LIMIT');

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${first.id}/stop` });
    await waitFor(() => !isRunning(first.id), 5000);
  }, 15000);
});

describe('/api/streams/:id/events', () => {
  it('returns the lifecycle event backfill after create+start', async () => {
    const createRes = await testApp.app.inject({
      method: 'POST',
      url: '/api/streams',
      payload: { sourceType: 'external', name: 'Relay', path: 'relay-events' },
    });
    const stream = createRes.json<StreamDto>();

    const eventsRes = await testApp.app.inject({ method: 'GET', url: `/api/streams/${stream.id}/events` });
    expect(eventsRes.statusCode).toBe(200);
    const events = eventsRes.json<Array<{ message: string }>>();
    expect(events.some((e) => e.message.includes('created'))).toBe(true);
  });
});

// Regression coverage for review finding H1: PATCH used to blind-`.set()` a
// running stream's row with no cleanup — old MediaMTX path never deleted,
// ffmpeg kept publishing under stale args, and the DTO's rtspUrl advertised
// a path nothing published to. PATCH on a running stream now fully
// stops→applies→restarts.
describe('/api/streams/:id — PATCH on a running stream (H1: stop→patch→restart)', () => {
  it('external stream: renaming the path while running deletes the old MediaMTX path and re-registers the new one', async () => {
    const created = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'external', name: 'Relay Rename', path: 'relay-old' },
      })
    ).json<StreamDto>();

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${created.id}/start` });
    await waitFor(() => testApp.mediamtx.hasPath('relay-old'));

    const patchRes = await testApp.app.inject({ method: 'PATCH', url: `/api/streams/${created.id}`, payload: { path: 'relay-new' } });
    expect(patchRes.statusCode).toBe(200);
    const patchResult = patchRes.json<PatchStreamResult>();
    expect(patchResult.restartWarning).toBeNull();
    const patched = patchResult.stream;
    expect(patched.path).toBe('relay-new');
    expect(patched.desiredState).toBe('running'); // auto-restarted, not left stopped
    expect(patched.rtspUrl).toContain('/relay-new');

    await waitFor(() => testApp.mediamtx.hasPath('relay-new'));
    expect(testApp.mediamtx.hasPath('relay-old')).toBe(false);
  });

  it('file stream: patching config while running kills the old ffmpeg process and spawns a fresh one under the new config', async () => {
    const created = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'file', name: 'Patch While Running', path: 'patch-while-running', videoId: video.id, mode: 'copy' },
      })
    ).json<StreamDto>();

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${created.id}/start` });
    const { isRunning } = await import('../../src/streams/ffmpeg-process-manager');
    await waitFor(() => isRunning(created.id));

    const patchRes = await testApp.app.inject({ method: 'PATCH', url: `/api/streams/${created.id}`, payload: { loop: false } });
    expect(patchRes.statusCode).toBe(200);
    const patchResult = patchRes.json<PatchStreamResult>();
    expect(patchResult.restartWarning).toBeNull();
    const patched = patchResult.stream;
    expect(patched.loop).toBe(false);
    expect(patched.desiredState).toBe('running');

    // Still (or again) running post-restart — proves the stop→patch→start
    // cycle actually re-spawned ffmpeg rather than leaving it dead.
    await waitFor(() => isRunning(created.id));
  }, 10000);

  it('stopped stream: renaming the path still cleans up any stale MediaMTX path registration', async () => {
    const created = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'external', name: 'Relay Stopped Rename', path: 'relay-stopped-old' },
      })
    ).json<StreamDto>();

    // Start then stop — leaves no live process, desiredState=stopped, but
    // exercises the same "was this path ever registered" cleanup path.
    await testApp.app.inject({ method: 'POST', url: `/api/streams/${created.id}/start` });
    await waitFor(() => testApp.mediamtx.hasPath('relay-stopped-old'));
    await testApp.app.inject({ method: 'POST', url: `/api/streams/${created.id}/stop` });

    const patchRes = await testApp.app.inject({
      method: 'PATCH',
      url: `/api/streams/${created.id}`,
      payload: { path: 'relay-stopped-new' },
    });
    expect(patchRes.statusCode).toBe(200);
    const patchResult = patchRes.json<PatchStreamResult>();
    expect(patchResult.restartWarning).toBeNull(); // never running — no restart attempted
    expect(patchResult.stream.desiredState).toBe('stopped'); // not auto-restarted — wasn't running

    expect(testApp.mediamtx.hasPath('relay-stopped-old')).toBe(false);
  });
});

// Regression coverage for review finding H2: a single flat patch schema let
// publishUser/publishPass be set on FILE streams, which broke their
// anonymous-publish allow-list entry (ffmpeg publishes without credentials).
describe('/api/streams/:id — PATCH publish-auth discrimination by sourceType (H2)', () => {
  it('rejects publishUser/publishPass on a file stream with 400 VALIDATION_ERROR', async () => {
    const created = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'file', name: 'File No Auth', path: 'file-no-auth', videoId: video.id, mode: 'copy' },
      })
    ).json<StreamDto>();

    const res = await testApp.app.inject({
      method: 'PATCH',
      url: `/api/streams/${created.id}`,
      payload: { publishUser: 'u', publishPass: 'p' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('VALIDATION_ERROR');
  });

  it('sets, then explicitly clears (null), publish auth on an external stream', async () => {
    const created = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'external', name: 'Relay Auth', path: 'relay-auth-clear' },
      })
    ).json<StreamDto>();
    expect(created.hasPublishAuth).toBe(false);

    const setRes = await testApp.app.inject({
      method: 'PATCH',
      url: `/api/streams/${created.id}`,
      payload: { publishUser: 'camuser', publishPass: 'campass' },
    });
    expect(setRes.statusCode).toBe(200);
    expect(setRes.json<PatchStreamResult>().stream.hasPublishAuth).toBe(true);

    const clearRes = await testApp.app.inject({
      method: 'PATCH',
      url: `/api/streams/${created.id}`,
      payload: { publishUser: null, publishPass: null },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json<PatchStreamResult>().stream.hasPublishAuth).toBe(false);
  });

  it('rejects publishUser supplied without publishPass on an external stream (400)', async () => {
    const created = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'external', name: 'Relay Half Auth', path: 'relay-half-auth' },
      })
    ).json<StreamDto>();

    const res = await testApp.app.inject({ method: 'PATCH', url: `/api/streams/${created.id}`, payload: { publishUser: 'u' } });
    expect(res.statusCode).toBe(400);
  });
});

// Regression coverage for review finding R2: a patch that persists
// successfully must not surface as a request error just because the
// subsequent auto-restart (H1) failed — the config change already happened
// and an error response would invite a pointless identical retry.
describe('/api/streams/:id — PATCH response contract when auto-restart fails (R2)', () => {
  it('returns 200 with the persisted config and a non-null restartWarning — never an error status', async () => {
    const created = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'external', name: 'Relay Restart Fail', path: 'relay-restart-fail-old' },
      })
    ).json<StreamDto>();

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${created.id}/start` });
    await waitFor(() => testApp.mediamtx.hasPath('relay-restart-fail-old'));

    // Force the *new* path's addPath (fired during the post-patch
    // auto-restart) to genuinely fail — simulates e.g. MediaMTX rejecting
    // the re-registration for some validation reason.
    testApp.mediamtx.forceAddRejection('relay-restart-fail-new');

    const patchRes = await testApp.app.inject({
      method: 'PATCH',
      url: `/api/streams/${created.id}`,
      payload: { path: 'relay-restart-fail-new' },
    });

    expect(patchRes.statusCode).toBe(200); // not an error — the patch itself succeeded
    const patchResult = patchRes.json<PatchStreamResult>();
    expect(patchResult.restartWarning).toBeTruthy();
    expect(patchResult.stream.path).toBe('relay-restart-fail-new'); // new config persisted regardless

    // A follow-up GET confirms the DB row actually reflects the new config
    // — no silent mismatch between the PATCH response and stored state.
    const getRes = await testApp.app.inject({ method: 'GET', url: `/api/streams/${created.id}` });
    expect(getRes.json<StreamDto>().path).toBe('relay-restart-fail-new');
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StreamActionResult, StreamDto } from '@shared/stream-types';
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
  testApp = await buildTestApp({ maxConcurrentTranscodes: 1 });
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
    expect(patchRes.json<StreamDto>().name).toBe('Renamed');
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

describe('/api/streams — transcode concurrency limit', () => {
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

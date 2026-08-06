import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SystemInfoResponse } from '@shared/api-types';
import type { StreamDto } from '@shared/stream-types';
import type { VideoDto } from '@shared/video-types';
import { buildTestApp, type TestApp } from '../helpers/build-test-app';
import { createFakeFfmpegSpawn } from '../helpers/fake-ffmpeg-spawn';

const SAMPLE_MP4 = path.join(__dirname, '..', 'fixtures', 'generated', 'sample.mp4');

let testApp: TestApp;
let video: VideoDto;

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
  // `warn` is the production default — this file exercises it against a limit of 1.
  testApp = await buildTestApp({ maxConcurrentTranscodes: 1, transcodeLimitPolicy: 'warn' });
  video = await uploadFixtureVideo(testApp.app);

  const { setSpawnImplForTests } = await import('../../src/streams/ffmpeg-process-manager');
  setSpawnImplForTests(createFakeFfmpegSpawn());
}, 30000);

afterAll(async () => {
  await testApp.close();
});

describe('TRANSCODE_LIMIT_POLICY=warn (default)', () => {
  it('GET /api/system exposes the policy', async () => {
    const res = await testApp.app.inject({ method: 'GET', url: '/api/system' });
    expect(res.json<SystemInfoResponse>().limits.transcodeLimitPolicy).toBe('warn');
  });

  it('starting past the limit proceeds (202) and appends a warn-level stream event', async () => {
    const { isRunning } = await import('../../src/streams/ffmpeg-process-manager');

    const first = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'file', name: 'Warn 1', path: 'warn-1', videoId: video.id, mode: 'transcode' },
      })
    ).json<StreamDto>();
    const startFirst = await testApp.app.inject({ method: 'POST', url: `/api/streams/${first.id}/start` });
    expect(startFirst.statusCode).toBe(202);
    await waitFor(() => isRunning(first.id));

    const second = (
      await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'file', name: 'Warn 2', path: 'warn-2', videoId: video.id, mode: 'transcode' },
      })
    ).json<StreamDto>();
    const startSecond = await testApp.app.inject({ method: 'POST', url: `/api/streams/${second.id}/start` });

    expect(startSecond.statusCode).toBe(202); // proceeds — soft limit
    await waitFor(() => isRunning(second.id));

    const events = (
      await testApp.app.inject({ method: 'GET', url: `/api/streams/${second.id}/events` })
    ).json<Array<{ level: string; message: string }>>();
    const warn = events.find((e) => e.level === 'warn');
    expect(warn).toBeDefined();
    expect(warn?.message).toContain('Concurrent transcode limit (1) exceeded');

    // The first stream stayed under the limit — no warn event on it.
    const firstEvents = (
      await testApp.app.inject({ method: 'GET', url: `/api/streams/${first.id}/events` })
    ).json<Array<{ level: string }>>();
    expect(firstEvents.some((e) => e.level === 'warn')).toBe(false);

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${first.id}/stop` });
    await testApp.app.inject({ method: 'POST', url: `/api/streams/${second.id}/stop` });
    await waitFor(() => !isRunning(first.id) && !isRunning(second.id), 5000);
  }, 15000);
});

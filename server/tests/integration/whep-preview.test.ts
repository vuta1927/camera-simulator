import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PatchStreamResult, StreamDto } from '@shared/stream-types';
import type { VideoDto } from '@shared/video-types';
import { buildTestApp, type TestApp } from '../helpers/build-test-app';
import { createFakeFfmpegSpawn } from '../helpers/fake-ffmpeg-spawn';

const SAMPLE_MP4 = path.join(__dirname, '..', 'fixtures', 'generated', 'sample.mp4');

let testApp: TestApp;
let video: VideoDto;
let previewSpawnCount = 0;

async function waitFor(predicate: () => boolean, timeoutMs = 4000, intervalMs = 25): Promise<void> {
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

async function createStream(payload: Record<string, unknown>): Promise<StreamDto> {
  const res = await testApp.app.inject({ method: 'POST', url: '/api/streams', payload });
  expect(res.statusCode).toBe(201);
  return res.json<StreamDto>();
}

beforeAll(async () => {
  testApp = await buildTestApp();
  video = await uploadFixtureVideo(testApp.app);

  const ffmpegManager = await import('../../src/streams/ffmpeg-process-manager');
  ffmpegManager.setSpawnImplForTests(createFakeFfmpegSpawn());

  const previewManager = await import('../../src/streams/whep-preview-manager');
  const fake = createFakeFfmpegSpawn();
  previewManager.setSpawnImplForTests((command, args, options) => {
    previewSpawnCount += 1;
    return fake(command, args, options);
  });
}, 30000);

afterAll(async () => {
  await testApp.close();
});

describe('WHEP preview transcode — DTO shape', () => {
  it('create with the flag → whepPreviewPath = {path}-preview; without → null', async () => {
    const flagged = await createStream({ sourceType: 'file', name: 'P1', path: 'prev-dto', videoId: video.id, mode: 'copy', whepPreviewTranscode: true });
    expect(flagged.whepPreviewTranscode).toBe(true);
    expect(flagged.whepPreviewPath).toBe('prev-dto-preview');

    const plain = await createStream({ sourceType: 'file', name: 'P2', path: 'prev-dto-off', videoId: video.id, mode: 'copy' });
    expect(plain.whepPreviewTranscode).toBe(false);
    expect(plain.whepPreviewPath).toBeNull();
  });

  it('rejects file+transcode+flag with 400', async () => {
    const res = await testApp.app.inject({
      method: 'POST',
      url: '/api/streams',
      payload: { sourceType: 'file', name: 'Bad', path: 'prev-bad', videoId: video.id, mode: 'transcode', whepPreviewTranscode: true },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('WHEP preview transcode — lifecycle', () => {
  it('start spawns the preview publisher and registers {path}-preview; stop kills it and deletes the path', async () => {
    const stream = await createStream({ sourceType: 'file', name: 'Live', path: 'prev-live', videoId: video.id, mode: 'copy', whepPreviewTranscode: true });
    const previewManager = await import('../../src/streams/whep-preview-manager');
    const spawnsBefore = previewSpawnCount;

    const startRes = await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    expect(startRes.statusCode).toBe(202);

    await waitFor(() => testApp.mediamtx.hasPath('prev-live-preview'));
    await waitFor(() => previewManager.isRunning(stream.id));
    expect(previewSpawnCount).toBe(spawnsBefore + 1);
    expect(previewManager.activeCount()).toBeGreaterThanOrEqual(1);

    const stopRes = await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/stop` });
    expect(stopRes.statusCode).toBe(202);
    await waitFor(() => !previewManager.isRunning(stream.id));
    expect(testApp.mediamtx.hasPath('prev-live-preview')).toBe(false);
  }, 15000);

  it('never spawns a preview for an unflagged stream', async () => {
    const stream = await createStream({ sourceType: 'file', name: 'NoPrev', path: 'prev-none', videoId: video.id, mode: 'copy' });
    const spawnsBefore = previewSpawnCount;

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    const { isRunning } = await import('../../src/streams/ffmpeg-process-manager');
    await waitFor(() => isRunning(stream.id));
    await new Promise((resolve) => setTimeout(resolve, 200)); // longer than the 50ms test start-delay

    expect(previewSpawnCount).toBe(spawnsBefore);
    expect(testApp.mediamtx.hasPath('prev-none-preview')).toBe(false);
    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/stop` });
  }, 15000);

  it('PATCH flipping the flag off while running removes the preview path and process', async () => {
    const stream = await createStream({ sourceType: 'external', name: 'ExtPrev', path: 'prev-ext', whepPreviewTranscode: true });
    const previewManager = await import('../../src/streams/whep-preview-manager');

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    await waitFor(() => previewManager.isRunning(stream.id));

    const patchRes = await testApp.app.inject({ method: 'PATCH', url: `/api/streams/${stream.id}`, payload: { whepPreviewTranscode: false } });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json<PatchStreamResult>().stream.whepPreviewPath).toBeNull();

    await waitFor(() => !previewManager.isRunning(stream.id));
    expect(testApp.mediamtx.hasPath('prev-ext-preview')).toBe(false);
    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/stop` });
  }, 15000);

  it('deleting a running flagged stream leaves no preview process or path behind', async () => {
    const stream = await createStream({ sourceType: 'file', name: 'DelPrev', path: 'prev-del', videoId: video.id, mode: 'copy', whepPreviewTranscode: true });
    const previewManager = await import('../../src/streams/whep-preview-manager');

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    await waitFor(() => previewManager.isRunning(stream.id));

    const delRes = await testApp.app.inject({ method: 'DELETE', url: `/api/streams/${stream.id}` });
    expect(delRes.statusCode).toBe(204);
    await waitFor(() => !previewManager.isRunning(stream.id));
    expect(testApp.mediamtx.hasPath('prev-del-preview')).toBe(false);
  }, 15000);
});

describe('WHEP preview transcode — publish-auth allow-list', () => {
  it('the anonymous publish allow-list includes preview paths even when another stream has auth', async () => {
    await createStream({ sourceType: 'external', name: 'Secure', path: 'prev-secure', publishUser: 'u', publishPass: 'p' });
    await createStream({ sourceType: 'file', name: 'Open', path: 'prev-open', videoId: video.id, mode: 'copy', whepPreviewTranscode: true });

    const globalConfig = testApp.mediamtx.getGlobalConfig();
    const users = globalConfig.authInternalUsers as Array<{ user: string; pass: string; permissions: Array<{ action: string; path?: string }> }>;
    const anonymous = users.find((u) => u.user === 'any' && u.pass === '' && u.permissions.some((p) => p.action === 'publish'));
    const publishPerm = anonymous?.permissions.find((p) => p.action === 'publish');

    expect(publishPerm?.path).toContain('prev-open-preview');
    expect(publishPerm?.path).not.toContain('prev-secure');
  });
});

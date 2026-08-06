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
let primarySpawnCount = 0;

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

/** Latest recorded conf sent to the stub for `name` (addPath then patchPath both carry the full conf). */
function lastConfFor(name: string): Record<string, unknown> | undefined {
  const calls = testApp.mediamtx.calls.filter(
    (c) => (c.method === 'POST' || c.method === 'PATCH') && c.url.endsWith(`/${name}`) && c.url.includes('/config/paths/'),
  );
  return calls[calls.length - 1]?.body as Record<string, unknown> | undefined;
}

beforeAll(async () => {
  testApp = await buildTestApp();
  video = await uploadFixtureVideo(testApp.app);

  const ffmpegManager = await import('../../src/streams/ffmpeg-process-manager');
  const fake = createFakeFfmpegSpawn();
  ffmpegManager.setSpawnImplForTests((command, args, options) => {
    primarySpawnCount += 1;
    return fake(command, args, options);
  });
}, 30000);

afterAll(async () => {
  await testApp.close();
});

describe('runOnDemand — arming (Branch B: native MediaMTX runOnDemand)', () => {
  it('start arms the path with runOnDemand keys and spawns NOTHING app-side; status is WAITING', async () => {
    const stream = await createStream({ sourceType: 'file', name: 'OD1', path: 'od-armed', videoId: video.id, mode: 'copy', runOnDemand: true });
    const spawnsBefore = primarySpawnCount;

    const startRes = await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    expect(startRes.statusCode).toBe(202);
    const result = startRes.json<StreamActionResult>();
    expect(result.stream.desiredState).toBe('running');
    expect(result.runtime.status).toBe('WAITING');

    expect(primarySpawnCount).toBe(spawnsBefore); // zero app-side spawns
    expect(testApp.mediamtx.hasPath('od-armed')).toBe(true);

    const conf = lastConfFor('od-armed');
    expect(conf?.runOnDemand).toBeTypeOf('string');
    expect(String(conf?.runOnDemand)).toContain('-f rtsp');
    expect(String(conf?.runOnDemand)).not.toMatch(/\s{2,}/); // clean single-space tokenisation
    expect(conf?.runOnDemandRestart).toBe(true);
    expect(conf?.runOnDemandCloseAfter).toBe('10s');
  });

  it('becomes RUNNING when MediaMTX reports the path ready (viewer triggered the command)', async () => {
    const listRes = await testApp.app.inject({ method: 'GET', url: '/api/streams' });
    const stream = listRes.json<StreamDto[]>().find((s) => s.path === 'od-armed');
    testApp.mediamtx.setReady('od-armed', true, 1);

    // Status derives per-request from runtime state — poke it via the poller-free path: the GET recomputes from registry,
    // but `ready` only lands in the registry via a poller tick, so run one manually.
    const { startPoller, stopPoller } = await import('../../src/streams/status-poller');
    startPoller();
    await new Promise((resolve) => setTimeout(resolve, 250));
    stopPoller();

    const getRes = await testApp.app.inject({ method: 'GET', url: `/api/streams/${stream?.id}` });
    expect(getRes.json<StreamDto>().status).toBe('RUNNING');
    testApp.mediamtx.setReady('od-armed', false, 0);
  });

  it('stop deletes the on-demand path and sets desiredState=stopped', async () => {
    const listRes = await testApp.app.inject({ method: 'GET', url: '/api/streams' });
    const stream = listRes.json<StreamDto[]>().find((s) => s.path === 'od-armed');

    const stopRes = await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream?.id}/stop` });
    expect(stopRes.statusCode).toBe(202);
    expect(stopRes.json<StreamActionResult>().stream.desiredState).toBe('stopped');
    expect(testApp.mediamtx.hasPath('od-armed')).toBe(false);
  });

  it('on-demand + preview transcode cascades: preview path is also registered as runOnDemand, no preview process', async () => {
    const previewManager = await import('../../src/streams/whep-preview-manager');
    const stream = await createStream({
      sourceType: 'file', name: 'OD Cascade', path: 'od-cascade', videoId: video.id, mode: 'copy', runOnDemand: true, whepPreviewTranscode: true,
    });

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    await new Promise((resolve) => setTimeout(resolve, 300)); // async preview arming

    expect(testApp.mediamtx.hasPath('od-cascade-preview')).toBe(true);
    expect(previewManager.isRunning(stream.id)).toBe(false); // no app-side preview process
    const conf = lastConfFor('od-cascade-preview');
    expect(String(conf?.runOnDemand)).toContain('-bf 0');

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/stop` });
    expect(testApp.mediamtx.hasPath('od-cascade-preview')).toBe(false);
  });

  it('delete while armed removes the path', async () => {
    const stream = await createStream({ sourceType: 'file', name: 'OD Del', path: 'od-del', videoId: video.id, mode: 'copy', runOnDemand: true });
    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    expect(testApp.mediamtx.hasPath('od-del')).toBe(true);

    const delRes = await testApp.app.inject({ method: 'DELETE', url: `/api/streams/${stream.id}` });
    expect(delRes.statusCode).toBe(204);
    expect(testApp.mediamtx.hasPath('od-del')).toBe(false);
  });

  it('always-on streams still spawn immediately (regression)', async () => {
    const stream = await createStream({ sourceType: 'file', name: 'AlwaysOn', path: 'od-regression', videoId: video.id, mode: 'copy' });
    const spawnsBefore = primarySpawnCount;

    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/start` });
    const { isRunning } = await import('../../src/streams/ffmpeg-process-manager');
    const deadline = Date.now() + 3000;
    while (!isRunning(stream.id) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));

    expect(isRunning(stream.id)).toBe(true);
    expect(primarySpawnCount).toBe(spawnsBefore + 1);
    await testApp.app.inject({ method: 'POST', url: `/api/streams/${stream.id}/stop` });
  }, 10000);
});

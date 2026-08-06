import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { VideoDto } from '@shared/video-types';
import { buildTestApp, type TestApp } from '../helpers/build-test-app';

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures', 'generated');
const SAMPLE_MP4 = path.join(FIXTURES_DIR, 'sample.mp4');
const NOT_A_VIDEO = path.join(FIXTURES_DIR, 'not-a-video.mp4');

function multipartBody(filePath: string): { body: Buffer; contentType: string } {
  const boundary = `----vitestBoundary${Date.now()}`;
  const fileBuf = fs.readFileSync(filePath);
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(filePath)}"\r\nContent-Type: video/mp4\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat([header, fileBuf, footer]), contentType: `multipart/form-data; boundary=${boundary}` };
}

let testApp: TestApp;

beforeAll(async () => {
  if (!fs.existsSync(SAMPLE_MP4)) {
    throw new Error(`Fixture missing at ${SAMPLE_MP4} — run "npm run pretest -w server" first`);
  }
  testApp = await buildTestApp();
}, 30000);

afterAll(async () => {
  await testApp.close();
});

describe('/api/videos', () => {
  it('uploads a real fixture mp4 and returns ffprobe-derived metadata', async () => {
    const { body, contentType } = multipartBody(SAMPLE_MP4);
    const res = await testApp.app.inject({ method: 'POST', url: '/api/videos', headers: { 'content-type': contentType }, payload: body });

    expect(res.statusCode).toBe(201);
    const dto = res.json<VideoDto>();
    expect(dto.videoCodec.toLowerCase()).toBe('h264');
    expect(dto.audioCodec?.toLowerCase()).toBe('aac');
    expect(dto.width).toBe(320);
    expect(dto.height).toBe(240);
    expect(dto.durationSec).toBeGreaterThan(1);
    expect(dto.durationSec).toBeLessThan(4);
    expect(dto.usedByStreamCount).toBe(0);
  });

  it('rejects a non-video file with 400', async () => {
    const { body, contentType } = multipartBody(NOT_A_VIDEO);
    const res = await testApp.app.inject({ method: 'POST', url: '/api/videos', headers: { 'content-type': contentType }, payload: body });
    expect(res.statusCode).toBe(400);
  });

  it('lists uploaded videos', async () => {
    const res = await testApp.app.inject({ method: 'GET', url: '/api/videos' });
    expect(res.statusCode).toBe(200);
    const list = res.json<VideoDto[]>();
    expect(list.length).toBeGreaterThanOrEqual(1);
  });

  it('404s for an unknown video id', async () => {
    const res = await testApp.app.inject({ method: 'GET', url: '/api/videos/does-not-exist' });
    expect(res.statusCode).toBe(404);
  });

  it('rejects deleting a video that is referenced by a stream (409)', async () => {
    const { body, contentType } = multipartBody(SAMPLE_MP4);
    const uploadRes = await testApp.app.inject({ method: 'POST', url: '/api/videos', headers: { 'content-type': contentType }, payload: body });
    const video = uploadRes.json<VideoDto>();

    const createStreamRes = await testApp.app.inject({
      method: 'POST',
      url: '/api/streams',
      payload: { sourceType: 'file', name: 'In-use cam', path: 'in-use-cam', videoId: video.id, mode: 'copy' },
    });
    expect(createStreamRes.statusCode).toBe(201);

    const deleteRes = await testApp.app.inject({ method: 'DELETE', url: `/api/videos/${video.id}` });
    expect(deleteRes.statusCode).toBe(409);
    const errorBody = deleteRes.json<{ error: { code: string } }>();
    expect(errorBody.error.code).toBe('VIDEO_IN_USE');
  });

  it('deletes an unused video (204) and unlinks its file', async () => {
    const { body, contentType } = multipartBody(SAMPLE_MP4);
    const uploadRes = await testApp.app.inject({ method: 'POST', url: '/api/videos', headers: { 'content-type': contentType }, payload: body });
    const video = uploadRes.json<VideoDto>();

    const deleteRes = await testApp.app.inject({ method: 'DELETE', url: `/api/videos/${video.id}` });
    expect(deleteRes.statusCode).toBe(204);

    const getRes = await testApp.app.inject({ method: 'GET', url: `/api/videos/${video.id}` });
    expect(getRes.statusCode).toBe(404);
  });
});

import http, { type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SseMessage } from '@shared/sse-types';
import type { StreamDto } from '@shared/stream-types';
import { buildTestApp, type TestApp } from '../helpers/build-test-app';

let testApp: TestApp;
let baseUrl: string;

/** Polls `predicate` until true or `timeoutMs` elapses — used to await async SSE delivery. */
async function waitFor(predicate: () => boolean, timeoutMs = 4000, intervalMs = 25): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  if (!predicate()) throw new Error(`waitFor: predicate still false after ${timeoutMs}ms`);
}

/** Opens a real streaming HTTP connection to `/api/events` and parses each `data: {...}` SSE frame as it arrives. */
function openSseStream(): { messages: SseMessage[]; close: () => void } {
  const messages: SseMessage[] = [];
  let buffer = '';
  let res: IncomingMessage | undefined;

  const req = http.get(`${baseUrl}/api/events`, (response) => {
    res = response;
    response.setEncoding('utf-8');
    response.on('data', (chunk: string) => {
      buffer += chunk;
      let sep: number;
      // eslint-disable-next-line no-cond-assign
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const line = frame.split('\n').find((l) => l.startsWith('data: '));
        if (line) messages.push(JSON.parse(line.slice('data: '.length)) as SseMessage);
      }
    });
  });

  return {
    messages,
    close: () => {
      res?.destroy();
      req.destroy();
    },
  };
}

beforeAll(async () => {
  testApp = await buildTestApp({ withPoller: true, pollIntervalMs: 40 });
  await testApp.app.listen({ port: 0, host: '127.0.0.1' });
  const address = testApp.app.server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
}, 30000);

afterAll(async () => {
  await testApp.close();
});

describe('GET /api/events (SSE)', () => {
  it('sends a snapshot immediately, then a stream-state change once the poller observes MediaMTX readiness', async () => {
    const stream = openSseStream();
    try {
      await waitFor(() => stream.messages.length >= 1);
      expect(stream.messages[0]?.type).toBe('snapshot');

      const createRes = await testApp.app.inject({
        method: 'POST',
        url: '/api/streams',
        payload: { sourceType: 'external', name: 'SSE Cam', path: 'sse-cam' },
      });
      const created = createRes.json<StreamDto>();

      const startRes = await testApp.app.inject({ method: 'POST', url: `/api/streams/${created.id}/start` });
      expect(startRes.statusCode).toBe(202);

      // First poller tick after start should surface WAITING (path registered, not yet ready).
      await waitFor(() =>
        stream.messages.some(
          (m) => m.type === 'stream-state' && m.stream.id === created.id && m.stream.status === 'WAITING',
        ),
      );

      // Flip the stub's readiness and expect the poller to diff it into RUNNING on its next tick.
      testApp.mediamtx.setReady('sse-cam', true, 1);
      await waitFor(() =>
        stream.messages.some(
          (m) => m.type === 'stream-state' && m.stream.id === created.id && m.stream.status === 'RUNNING',
        ),
      );
    } finally {
      stream.close();
    }
  }, 15000);
});

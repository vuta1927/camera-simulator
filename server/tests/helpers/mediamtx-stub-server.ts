import http from 'node:http';
import type { AddressInfo } from 'node:net';

interface RecordedCall {
  method: string;
  url: string;
  body: unknown;
}

export interface MediamtxStubServer {
  port: number;
  calls: RecordedCall[];
  /** Flips a registered path's `ready`/`readers` — drives `status-poller` transitions in integration tests. */
  setReady(name: string, ready: boolean, readers?: number): void;
  /** True once `addPath` has been called for `name` (regardless of current ready state). */
  hasPath(name: string): boolean;
  /** Makes the next `addPath(name, ...)` return 400 without registering it — simulates a genuine validation rejection (not a duplicate). */
  forceAddRejection(name: string): void;
  /** Registers `count` synthetic paths (`prefix0..prefixN-1`) directly — exercises `paths/list` pagination without N addPath round-trips. */
  seedPaths(count: number, prefix?: string): void;
  /** Overrides the `pageCount` reported by `paths/list` (items still sliced honestly) — simulates a malformed/bogus pageCount. */
  forcePageCount(pageCount: number | null): void;
  getGlobalConfig(): Record<string, unknown>;
  close(): Promise<void>;
}

interface PathState {
  conf: Record<string, unknown>;
  ready: boolean;
  readers: unknown[];
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw.length > 0 ? (JSON.parse(raw) as unknown) : undefined;
}

/**
 * Real `node:http` server implementing the subset of the MediaMTX v3 Control
 * API this app calls (`control-api-client.ts`), including the verified
 * `ready`-shaped `paths/list` payload and the non-idempotent `addPath`
 * (400 on duplicate) — exercises the real fetch-based client, not a mock.
 */
export async function startMediamtxStub(): Promise<MediamtxStubServer> {
  const paths = new Map<string, PathState>();
  const forcedRejections = new Set<string>();
  let forcedPageCount: number | null = null;
  let globalConfig: Record<string, unknown> = { authInternalUsers: [] };
  const calls: RecordedCall[] = [];

  const server = http.createServer((req, res) => {
    void (async () => {
      const url = req.url ?? '';
      const method = req.method ?? 'GET';
      const body = method === 'GET' || method === 'DELETE' ? undefined : await readJsonBody(req);
      calls.push({ method, url, body });

      const send = (status: number, json?: unknown): void => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(json !== undefined ? JSON.stringify(json) : '');
      };

      if (method === 'GET' && url.startsWith('/v3/paths/list')) {
        // Mirrors real mediamtx v1.20.0 pagination: 0-based `page`, default `itemsPerPage` 100.
        const query = new URL(url, 'http://stub').searchParams;
        const itemsPerPage = Number(query.get('itemsPerPage') ?? 100);
        const page = Number(query.get('page') ?? 0);
        const all = [...paths.entries()].map(([name, state]) => ({
          name,
          confName: name,
          ready: state.ready,
          online: state.ready,
          readers: state.readers,
        }));
        const items = all.slice(page * itemsPerPage, (page + 1) * itemsPerPage);
        const pageCount = forcedPageCount ?? Math.max(1, Math.ceil(all.length / itemsPerPage));
        send(200, { itemCount: all.length, pageCount, items });
        return;
      }

      const addMatch = /^\/v3\/config\/paths\/add\/([^/]+)$/.exec(url);
      if (method === 'POST' && addMatch?.[1]) {
        const name = decodeURIComponent(addMatch[1]);
        if (forcedRejections.delete(name)) {
          send(400, { error: 'validation failed' });
          return;
        }
        if (paths.has(name)) {
          send(400, { error: 'path already exists' });
          return;
        }
        paths.set(name, { conf: (body as Record<string, unknown>) ?? {}, ready: false, readers: [] });
        send(200, {});
        return;
      }

      const getMatch = /^\/v3\/config\/paths\/get\/([^/]+)$/.exec(url);
      if (method === 'GET' && getMatch?.[1]) {
        const state = paths.get(decodeURIComponent(getMatch[1]));
        if (!state) {
          send(404, { error: 'not found' });
          return;
        }
        send(200, state.conf);
        return;
      }

      const patchMatch = /^\/v3\/config\/paths\/patch\/([^/]+)$/.exec(url);
      if (method === 'PATCH' && patchMatch?.[1]) {
        const state = paths.get(decodeURIComponent(patchMatch[1]));
        if (!state) {
          send(404, { error: 'not found' });
          return;
        }
        state.conf = { ...state.conf, ...(body as Record<string, unknown>) };
        send(200, {});
        return;
      }

      const deleteMatch = /^\/v3\/config\/paths\/delete\/([^/]+)$/.exec(url);
      if (method === 'DELETE' && deleteMatch?.[1]) {
        const name = decodeURIComponent(deleteMatch[1]);
        if (!paths.has(name)) {
          send(404, { error: 'not found' });
          return;
        }
        paths.delete(name);
        send(200, {});
        return;
      }

      if (method === 'GET' && url === '/v3/config/global/get') {
        send(200, globalConfig);
        return;
      }

      if (method === 'PATCH' && url === '/v3/config/global/patch') {
        globalConfig = { ...globalConfig, ...(body as Record<string, unknown>) };
        send(200, {});
        return;
      }

      send(404, { error: `unhandled stub route: ${method} ${url}` });
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    port,
    calls,
    setReady(name, ready, readers = ready ? 1 : 0) {
      const state = paths.get(name);
      if (state) {
        state.ready = ready;
        state.readers = Array.from({ length: readers }, (_, i) => ({ id: String(i) }));
      }
    },
    hasPath: (name) => paths.has(name),
    forceAddRejection: (name) => forcedRejections.add(name),
    seedPaths(count, prefix = 'seeded') {
      for (let i = 0; i < count; i += 1) {
        paths.set(`${prefix}${i}`, { conf: { source: 'publisher' }, ready: false, readers: [] });
      }
    },
    forcePageCount: (pageCount) => {
      forcedPageCount = pageCount;
    },
    getGlobalConfig: () => globalConfig,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

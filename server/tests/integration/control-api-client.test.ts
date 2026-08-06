import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startMediamtxStub, type MediamtxStubServer } from '../helpers/mediamtx-stub-server';

// Dynamic import (after MEDIAMTX_API_PORT is pointed at the stub) so
// `control-api-client.ts`'s `env` singleton picks up the stub's port before
// any request is made — see `tests/helpers/vitest-setup-env.ts` for why
// static imports of app config must be deferred in test files.
type ControlApiClientModule = typeof import('../../src/mediamtx/control-api-client');

let stub: MediamtxStubServer;
let client: ControlApiClientModule;

beforeAll(async () => {
  stub = await startMediamtxStub();
  process.env.MEDIAMTX_API_PORT = String(stub.port);
  client = await import('../../src/mediamtx/control-api-client');
});

afterAll(async () => {
  await stub.close();
});

describe('control-api-client (vs local stub)', () => {
  it('listPaths() returns the verified `ready`-shaped items', async () => {
    await client.addPath('cam1', { source: 'publisher' });
    stub.setReady('cam1', true, 2);

    const items = await client.listPaths();
    expect(items).toEqual([{ name: 'cam1', confName: 'cam1', ready: true, online: true, readers: [{ id: '0' }, { id: '1' }] }]);
  });

  it('addPath() succeeds (200) for a new path', async () => {
    await expect(client.addPath('cam2', { source: 'publisher' })).resolves.toBeUndefined();
    expect(stub.hasPath('cam2')).toBe(true);
  });

  it('addPath() on an existing path (400) is treated as success via getPathConfig confirmation, not retried', async () => {
    await client.addPath('cam3', { source: 'publisher' });
    const callsBefore = stub.calls.length;

    await expect(client.addPath('cam3', { source: 'publisher' })).resolves.toBeUndefined();

    // The 400 POST plus exactly one confirmation GET — never a blind retry of the POST itself.
    const callsAfter = stub.calls.slice(callsBefore);
    expect(callsAfter).toHaveLength(2);
    expect(callsAfter[0]).toMatchObject({ method: 'POST', url: '/v3/config/paths/add/cam3' });
    expect(callsAfter[1]).toMatchObject({ method: 'GET', url: '/v3/config/paths/get/cam3' });
  });

  it('addPath() on a genuine validation rejection (400, getPathConfig confirms it does not exist) rethrows MediamtxApiError', async () => {
    stub.forceAddRejection('rejected-path');
    await expect(client.addPath('rejected-path', { source: 'publisher' })).rejects.toThrow(client.MediamtxApiError);
    expect(stub.hasPath('rejected-path')).toBe(false);
  });

  it('getPathConfig() returns null (not throw) for a 404/unknown path', async () => {
    await expect(client.getPathConfig('does-not-exist')).resolves.toBeNull();
  });

  it('patchPath() applies a config update to an existing path', async () => {
    await client.addPath('cam4', { source: 'publisher' });
    await expect(client.patchPath('cam4', { source: 'redirect' })).resolves.toBeUndefined();
    await expect(client.getPathConfig('cam4')).resolves.toMatchObject({ source: 'redirect' });
  });

  it('deletePath() succeeds for an existing path', async () => {
    await client.addPath('cam5', { source: 'publisher' });
    await expect(client.deletePath('cam5')).resolves.toBeUndefined();
    expect(stub.hasPath('cam5')).toBe(false);
  });

  it('deletePath() 404 (already gone) is treated as success, not an error', async () => {
    await expect(client.deletePath('never-existed')).resolves.toBeUndefined();
  });

  it('getGlobalConfig()/patchGlobal() round-trip a full authInternalUsers replacement', async () => {
    const users = [{ user: 'any', pass: '', ips: [], permissions: [{ action: 'read' as const }] }];
    await client.patchGlobal({ authInternalUsers: users });
    await expect(client.getGlobalConfig()).resolves.toMatchObject({ authInternalUsers: users });
  });

  it('wraps unreachable-server failures in MediamtxUnavailableError', async () => {
    const { env } = await import('../../src/config/env');
    const originalPort = env.MEDIAMTX_API_PORT;
    env.MEDIAMTX_API_PORT = 1; // nothing listens on port 1 — connection refused
    try {
      await expect(client.listPaths()).rejects.toThrow(client.MediamtxUnavailableError);
    } finally {
      env.MEDIAMTX_API_PORT = originalPort;
    }
  });

  it('wraps a genuine request timeout (server accepts but never responds) in MediamtxUnavailableError', async () => {
    const hangingServer = net.createServer((socket) => {
      // Accept the TCP connection but never write an HTTP response — forces
      // the client's 3s AbortSignal.timeout to fire.
      socket.on('data', () => undefined);
    });
    await new Promise<void>((resolve) => hangingServer.listen(0, '127.0.0.1', resolve));
    const hangingPort = (hangingServer.address() as { port: number }).port;

    const { env } = await import('../../src/config/env');
    const originalPort = env.MEDIAMTX_API_PORT;
    env.MEDIAMTX_API_PORT = hangingPort;
    try {
      await expect(client.listPaths()).rejects.toThrow(client.MediamtxUnavailableError);
    } finally {
      env.MEDIAMTX_API_PORT = originalPort;
      await new Promise<void>((resolve) => hangingServer.close(() => resolve()));
    }
  }, 10000);
});

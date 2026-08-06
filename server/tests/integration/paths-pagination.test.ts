import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMediamtxStub, type MediamtxStubServer } from '../helpers/mediamtx-stub-server';

// Dynamic import (after MEDIAMTX_API_PORT is pointed at the stub) so the
// client's `env` singleton picks up the stub's port — same pattern as
// `control-api-client.test.ts`. Fresh stub per test: each case needs a
// different seeded path count.
type ControlApiClientModule = typeof import('../../src/mediamtx/control-api-client');

let stub: MediamtxStubServer;
let client: ControlApiClientModule;

beforeEach(async () => {
  stub = await startMediamtxStub();
  process.env.MEDIAMTX_API_PORT = String(stub.port);
  client = await import('../../src/mediamtx/control-api-client');
  const { env } = await import('../../src/config/env');
  env.MEDIAMTX_API_PORT = stub.port; // env singleton survives across tests in this file — repoint it
});

afterEach(async () => {
  await stub.close();
});

describe('listPaths() pagination (>100 paths)', () => {
  it('returns all 250 seeded paths (would be 100 under the old single-page fetch)', async () => {
    stub.seedPaths(250);
    const items = await client.listPaths();
    expect(items).toHaveLength(250);
    expect(new Set(items.map((i) => i.name)).size).toBe(250);
  });

  it('returns all 1500 paths across two 1000-item pages, deduped by name', async () => {
    stub.seedPaths(1500);
    const items = await client.listPaths();
    expect(items).toHaveLength(1500);
    expect(new Set(items.map((i) => i.name)).size).toBe(1500);
  });

  it('returns [] when no paths exist', async () => {
    await expect(client.listPaths()).resolves.toEqual([]);
  });

  it('terminates (no infinite loop) when the stub reports a bogus pageCount with empty follow-up pages', async () => {
    stub.seedPaths(3);
    stub.forcePageCount(99);
    const items = await client.listPaths();
    expect(items).toHaveLength(3);
  });
});

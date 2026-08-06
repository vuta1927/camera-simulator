import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import ffmpegStaticPath from 'ffmpeg-static';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthInternalUsers } from '../../src/streams/publish-auth-sync';
import type { MediamtxSupervisor } from '../../src/mediamtx/process-supervisor';

type ControlApiClientModule = typeof import('../../src/mediamtx/control-api-client');

/**
 * Boots the real, pinned MediaMTX v1.20.0 binary and proves the publish-auth
 * model (phase-03 deviation: positive-enumeration allow-list, not the
 * spec's negative-lookahead regex — RE2 has no lookaround) against a live
 * process, not a stub. Opt-in via `SMOKE=1` (also gated at the vitest.config
 * include level) — spawns real ffmpeg/mediamtx child processes and takes a
 * few seconds per publish attempt.
 */
const SMOKE = process.env.SMOKE === '1';

/** Grabs 3 distinct free localhost ports (API/RTSP/WebRTC) — all opened together, then released, to avoid reuse collisions. */
async function getThreeFreePorts(): Promise<[number, number, number]> {
  const servers = await Promise.all(
    Array.from(
      { length: 3 },
      () =>
        new Promise<net.Server>((resolve, reject) => {
          const server = net.createServer();
          server.listen(0, '127.0.0.1', () => resolve(server));
          server.on('error', reject);
        }),
    ),
  );
  const [a, b, c] = servers.map((server) => (server.address() as AddressInfo).port);
  await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  if (a === undefined || b === undefined || c === undefined) throw new Error('failed to allocate 3 free ports');
  return [a, b, c];
}

/** Runs a short real ffmpeg publish attempt against `rtspUrl`. Returns whether it exited cleanly (published successfully). */
function attemptPublish(rtspUrl: string): { ok: boolean; detail: string } {
  if (!ffmpegStaticPath) throw new Error('ffmpeg-static did not resolve a binary path');
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=5',
    '-t', '2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-rtsp_transport', 'tcp', '-f', 'rtsp', rtspUrl,
  ];
  try {
    execFileSync(ffmpegStaticPath, args, { timeout: 10000, windowsHide: true, stdio: 'pipe' });
    return { ok: true, detail: 'exit 0' };
  } catch (err) {
    const e = err as { status?: number | null; signal?: string | null; stderr?: Buffer };
    return { ok: false, detail: `status=${e.status ?? 'null'} signal=${e.signal ?? 'null'} stderr_tail=${(e.stderr?.toString() ?? '').slice(-300)}` };
  }
}

describe.skipIf(!SMOKE)('publish-auth against a real MediaMTX 1.20.0 binary (SMOKE=1)', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-sim-smoke-'));
  const AUTH_USER = 'camuser';
  const AUTH_PASS = 'camp4ss';

  let apiPort: number;
  let rtspPort: number;
  let webrtcPort: number;
  let supervisor: MediamtxSupervisor;
  let client: ControlApiClientModule;

  beforeAll(async () => {
    [apiPort, rtspPort, webrtcPort] = await getThreeFreePorts();

    const { writeMediamtxConfig } = await import('../../src/mediamtx/config-generator');
    const configPath = path.join(dataDir, 'mediamtx.yml');
    writeMediamtxConfig(configPath, { MEDIAMTX_API_PORT: apiPort, RTSP_PORT: rtspPort, WEBRTC_PORT: webrtcPort });

    const { env } = await import('../../src/config/env');
    env.MEDIAMTX_API_PORT = apiPort;
    env.RTSP_PORT = rtspPort;
    env.WEBRTC_PORT = webrtcPort;

    const binaryPath = path.join(env.binDir, process.platform === 'win32' ? 'mediamtx.exe' : 'mediamtx');
    if (!fs.existsSync(binaryPath)) {
      throw new Error(`mediamtx binary not found at ${binaryPath} — run "npm run setup" first`);
    }

    const { createMediamtxSupervisor } = await import('../../src/mediamtx/process-supervisor');
    supervisor = createMediamtxSupervisor(binaryPath, configPath);
    await supervisor.start();

    client = await import('../../src/mediamtx/control-api-client');
    await client.addPath('secure-cam', { source: 'publisher' });
    await client.addPath('open-cam', { source: 'publisher' });

    const authInternalUsers = buildAuthInternalUsers(
      ['secure-cam', 'open-cam'],
      [{ path: 'secure-cam', publishUser: AUTH_USER, publishPass: AUTH_PASS }],
    );
    await client.patchGlobal({ authInternalUsers });
  }, 30000);

  afterAll(async () => {
    await supervisor?.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('authed publish to the auth\'d path is accepted', () => {
    const url = `rtsp://${AUTH_USER}:${AUTH_PASS}@127.0.0.1:${rtspPort}/secure-cam`;
    const result = attemptPublish(url);
    expect(result.ok, result.detail).toBe(true);
  }, 15000);

  it('anonymous publish to the auth\'d path is rejected', () => {
    const url = `rtsp://127.0.0.1:${rtspPort}/secure-cam`;
    const result = attemptPublish(url);
    expect(result.ok, `expected anonymous publish to be rejected but it succeeded (${result.detail})`).toBe(false);
  }, 15000);

  it('anonymous publish to a non-auth\'d path is still accepted (regex exclusion is scoped)', () => {
    const url = `rtsp://127.0.0.1:${rtspPort}/open-cam`;
    const result = attemptPublish(url);
    expect(result.ok, result.detail).toBe(true);
  }, 15000);
});

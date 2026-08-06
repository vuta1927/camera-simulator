import { describe, expect, it } from 'vitest';
import { buildAuthInternalUsers } from '../../src/streams/publish-auth-sync';

describe('buildAuthInternalUsers', () => {
  it('0 auth\'d paths → unrestricted anonymous publish (current default behavior)', () => {
    const users = buildAuthInternalUsers(['cam1', 'cam2'], []);
    const anyUser = users[0];
    expect(anyUser?.user).toBe('any');
    expect(anyUser?.permissions).toEqual(
      expect.arrayContaining([{ action: 'read' }, { action: 'playback' }, { action: 'publish' }]),
    );
    // no path restriction on the publish permission when nothing is auth'd
    const publishPerm = anyUser?.permissions.find((p) => p.action === 'publish');
    expect(publishPerm?.path).toBeUndefined();
  });

  it('always preserves the api/metrics localhost entry as the second element', () => {
    const users = buildAuthInternalUsers(['cam1'], []);
    expect(users[1]).toEqual({
      user: 'any',
      pass: '',
      ips: ['127.0.0.1', '::1'],
      permissions: [{ action: 'api' }, { action: 'metrics' }, { action: 'pprof' }],
    });
  });

  it('1 auth\'d path → anonymous publish allow-list enumerates every other known path (positive-enumeration, not negative-lookahead)', () => {
    const users = buildAuthInternalUsers(['open1', 'secure1'], [{ path: 'secure1', publishUser: 'u1', publishPass: 'p1' }]);
    const anyUser = users[0];
    const publishPerm = anyUser?.permissions.find((p) => p.action === 'publish');
    expect(publishPerm?.path).toBe('~^(open1)$');
    // RE2-safe: no lookahead syntax anywhere in the generated pattern
    expect(publishPerm?.path).not.toMatch(/\?!/);
  });

  it('N auth\'d paths → enumerates all remaining open paths, alternation-joined', () => {
    const users = buildAuthInternalUsers(
      ['open1', 'open2', 'secure1', 'secure2'],
      [
        { path: 'secure1', publishUser: 'u1', publishPass: 'p1' },
        { path: 'secure2', publishUser: 'u2', publishPass: 'p2' },
      ],
    );
    const anyUser = users[0];
    const publishPerm = anyUser?.permissions.find((p) => p.action === 'publish');
    expect(publishPerm?.path).toBe('~^(open1|open2)$');
  });

  it('every known path is auth\'d → anonymous publish permission is omitted entirely (denied everywhere)', () => {
    const users = buildAuthInternalUsers(['secure1'], [{ path: 'secure1', publishUser: 'u1', publishPass: 'p1' }]);
    const anyUser = users[0];
    const publishPerm = anyUser?.permissions.find((p) => p.action === 'publish');
    expect(publishPerm).toBeUndefined();
    // read/playback remain available to anonymous viewers regardless
    expect(anyUser?.permissions).toEqual(expect.arrayContaining([{ action: 'read' }, { action: 'playback' }]));
  });

  it('appends one dedicated entry per auth\'d stream, scoped to its own path only', () => {
    const users = buildAuthInternalUsers(
      ['secure1', 'secure2'],
      [
        { path: 'secure1', publishUser: 'u1', publishPass: 'p1' },
        { path: 'secure2', publishUser: 'u2', publishPass: 'p2' },
      ],
    );
    // [any, api/metrics, ...perStream]
    expect(users).toHaveLength(4);
    expect(users[2]).toEqual({ user: 'u1', pass: 'p1', ips: [], permissions: [{ action: 'publish', path: 'secure1' }] });
    expect(users[3]).toEqual({ user: 'u2', pass: 'p2', ips: [], permissions: [{ action: 'publish', path: 'secure2' }] });
  });

  it('no known paths at all → any-user still emits the unrestricted default (matches 0-auth behavior)', () => {
    const users = buildAuthInternalUsers([], []);
    const publishPerm = users[0]?.permissions.find((p) => p.action === 'publish');
    expect(publishPerm).toEqual({ action: 'publish' });
  });

  it('defaults the api/metrics entry to loopback-only (native/managed mode)', () => {
    const users = buildAuthInternalUsers(['cam1'], []);
    expect(users[1]?.ips).toEqual(['127.0.0.1', '::1']);
  });

  it('accepts an explicit apiMetricsIps override (Docker unmanaged mode: app reaches mediamtx from a non-loopback container IP)', () => {
    const users = buildAuthInternalUsers(['cam1'], [], []);
    expect(users[1]?.ips).toEqual([]);
    expect(users[1]?.permissions).toEqual([{ action: 'api' }, { action: 'metrics' }, { action: 'pprof' }]);
  });
});

import { describe, expect, it } from 'vitest';
import { deriveStatus, type RuntimeState, type StatusDerivationContext } from '../../src/streams/stream-runtime-registry';

const NOW = 1_700_000_000_000;

function runtime(overrides: Partial<RuntimeState> = {}): RuntimeState {
  return {
    streamId: 's1',
    pid: null,
    retries: 0,
    startedAt: null,
    lastExitCode: null,
    lastError: null,
    readers: 0,
    ready: false,
    ffmpegHealthySince: null,
    registerFailed: false,
    mediamtxDown: false,
    ...overrides,
  };
}

function fileCtx(overrides: Partial<StatusDerivationContext> = {}): StatusDerivationContext {
  return { sourceType: 'file', desiredState: 'running', loop: true, ...overrides };
}

function externalCtx(overrides: Partial<StatusDerivationContext> = {}): StatusDerivationContext {
  return { sourceType: 'external', desiredState: 'running', loop: true, ...overrides };
}

describe('deriveStatus', () => {
  it('desiredState=stopped always wins → STOPPED, regardless of runtime', () => {
    expect(deriveStatus(runtime({ pid: 123, ready: true }), fileCtx({ desiredState: 'stopped' }), NOW)).toBe('STOPPED');
    expect(deriveStatus(runtime({ ready: true }), externalCtx({ desiredState: 'stopped' }), NOW)).toBe('STOPPED');
  });

  it('mediamtxDown → ERROR for both source types when desired=running', () => {
    expect(deriveStatus(runtime({ mediamtxDown: true }), fileCtx(), NOW)).toBe('ERROR');
    expect(deriveStatus(runtime({ mediamtxDown: true }), externalCtx(), NOW)).toBe('ERROR');
  });

  it('treats a missing runtime (never run this process lifetime) as fully idle', () => {
    expect(deriveStatus(undefined, fileCtx({ desiredState: 'stopped' }), NOW)).toBe('STOPPED');
  });

  describe('file source', () => {
    it('no pid, no retries, no exit code → STARTING (spawning)', () => {
      expect(deriveStatus(runtime(), fileCtx(), NOW)).toBe('STARTING');
    });

    it('pid set, ready=false, within the 20s grace window → STARTING', () => {
      const rt = runtime({ pid: 111, ready: false, startedAt: NOW - 5000 });
      expect(deriveStatus(rt, fileCtx(), NOW)).toBe('STARTING');
    });

    it('pid set, ready=false, past the 20s grace window → ERROR', () => {
      const rt = runtime({ pid: 111, ready: false, startedAt: NOW - 20_001 });
      expect(deriveStatus(rt, fileCtx(), NOW)).toBe('ERROR');
    });

    it('pid set, ready=true → RUNNING', () => {
      const rt = runtime({ pid: 111, ready: true, startedAt: NOW - 1000 });
      expect(deriveStatus(rt, fileCtx(), NOW)).toBe('RUNNING');
    });

    it('exit 0 with loop off (natural EOF) → STOPPED, not ERROR', () => {
      const rt = runtime({ pid: null, lastExitCode: 0 });
      expect(deriveStatus(rt, fileCtx({ loop: false }), NOW)).toBe('STOPPED');
    });

    it('exit 0 with loop ON (should not naturally EOF, but a stray 0 exit still awaits respawn) → STARTING', () => {
      const rt = runtime({ pid: null, lastExitCode: 0 });
      expect(deriveStatus(rt, fileCtx({ loop: true }), NOW)).toBe('STARTING');
    });

    it('retries exceed MAX_RETRIES with no pid → ERROR (retries exhausted)', () => {
      const rt = runtime({ pid: null, retries: 6 });
      expect(deriveStatus(rt, fileCtx(), NOW)).toBe('ERROR');
    });

    it('retries at the boundary (== MAX_RETRIES) with no pid → still awaiting a scheduled restart, not ERROR', () => {
      const rt = runtime({ pid: null, retries: 5 });
      expect(deriveStatus(rt, fileCtx(), NOW)).toBe('STARTING');
    });
  });

  describe('external source', () => {
    it('path registered, ready=false → WAITING', () => {
      expect(deriveStatus(runtime({ ready: false }), externalCtx(), NOW)).toBe('WAITING');
    });

    it('ready=true → RUNNING', () => {
      expect(deriveStatus(runtime({ ready: true }), externalCtx(), NOW)).toBe('RUNNING');
    });

    it('registerFailed → ERROR, even if ready happens to be true', () => {
      expect(deriveStatus(runtime({ registerFailed: true, ready: true }), externalCtx(), NOW)).toBe('ERROR');
    });

    it('no runtime at all + desired=running → WAITING (idle default)', () => {
      expect(deriveStatus(undefined, externalCtx(), NOW)).toBe('WAITING');
    });
  });
});

describe('deriveStatus — runOnDemand file streams (phase 03, Branch B)', () => {
  it('armed with no viewer (no pid, not ready) -> WAITING', () => {
    expect(deriveStatus(runtime(), fileCtx({ runOnDemand: true }), NOW)).toBe('WAITING');
  });

  it('viewer connected, MediaMTX-spawned ffmpeg publishing (ready) -> RUNNING', () => {
    expect(deriveStatus(runtime({ ready: true }), fileCtx({ runOnDemand: true }), NOW)).toBe('RUNNING');
  });

  it('desiredState=stopped -> STOPPED regardless of arming', () => {
    expect(deriveStatus(runtime(), fileCtx({ runOnDemand: true, desiredState: 'stopped' }), NOW)).toBe('STOPPED');
  });

  it('unsafe-token fallback (app-side pid set) uses normal file rules, not WAITING', () => {
    const rt = runtime({ pid: 1234, startedAt: NOW - 1000 });
    expect(deriveStatus(rt, fileCtx({ runOnDemand: true }), NOW)).toBe('STARTING');
    expect(deriveStatus(runtime({ pid: 1234, ready: true }), fileCtx({ runOnDemand: true }), NOW)).toBe('RUNNING');
  });

  it('always-on file streams are unaffected (regression)', () => {
    expect(deriveStatus(runtime(), fileCtx(), NOW)).toBe('STARTING');
  });
});

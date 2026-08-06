import { describe, expect, it } from 'vitest';
import { decideTranscodeLimit } from '../../src/streams/transcode-limit-policy';

describe('decideTranscodeLimit', () => {
  it('always allows copy mode, even at/over the limit, under both policies', () => {
    expect(decideTranscodeLimit({ mode: 'copy', activeTranscodes: 99, limit: 4, policy: 'warn' })).toEqual({ allow: true, warning: null });
    expect(decideTranscodeLimit({ mode: 'copy', activeTranscodes: 99, limit: 4, policy: 'reject' })).toEqual({ allow: true, warning: null });
  });

  it('allows transcode under the limit with no warning, under both policies', () => {
    expect(decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 3, limit: 4, policy: 'warn' })).toEqual({ allow: true, warning: null });
    expect(decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 3, limit: 4, policy: 'reject' })).toEqual({ allow: true, warning: null });
  });

  it('warn policy: at the limit allows with a warning', () => {
    const decision = decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 4, limit: 4, policy: 'warn' });
    expect(decision.allow).toBe(true);
    if (decision.allow) expect(decision.warning).toContain('(4)');
  });

  it('warn policy: over the limit allows with a warning', () => {
    const decision = decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 7, limit: 4, policy: 'warn' });
    expect(decision.allow).toBe(true);
    if (decision.allow) expect(decision.warning).not.toBeNull();
  });

  it('reject policy: at the limit rejects with a message containing the limit', () => {
    const decision = decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 4, limit: 4, policy: 'reject' });
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.message).toContain('(4)');
  });

  it('reject policy: over the limit rejects', () => {
    expect(decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 5, limit: 4, policy: 'reject' }).allow).toBe(false);
  });

  it('limit=1 edge: first transcode allowed, second decided by policy', () => {
    expect(decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 0, limit: 1, policy: 'reject' }).allow).toBe(true);
    expect(decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 1, limit: 1, policy: 'reject' }).allow).toBe(false);
    const warned = decideTranscodeLimit({ mode: 'transcode', activeTranscodes: 1, limit: 1, policy: 'warn' });
    expect(warned.allow).toBe(true);
    if (warned.allow) expect(warned.warning).toContain('(1)');
  });
});

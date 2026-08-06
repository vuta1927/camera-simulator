import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/utils/http-errors';
import { PATH_RE, assertCopyCompatible, createStreamSchema, patchStreamSchema } from '../../src/streams/stream-validation';

describe('PATH_RE', () => {
  it.each(['cam1', 'front-door', 'lobby_2', 'a', 'A1_-9'])('accepts %s', (value) => {
    expect(PATH_RE.test(value)).toBe(true);
  });

  it.each(['', 'has space', 'slash/path', 'a'.repeat(65), 'emoji😀'])('rejects %s', (value) => {
    expect(PATH_RE.test(value)).toBe(false);
  });
});

describe('createStreamSchema — file source', () => {
  const base = { sourceType: 'file' as const, name: 'Front Door', path: 'front-door', videoId: 'vid1' };

  it('applies documented defaults', () => {
    const parsed = createStreamSchema.parse(base);
    if (parsed.sourceType !== 'file') throw new Error('expected file');
    expect(parsed.mode).toBe('copy');
    expect(parsed.videoCodec).toBe('h264');
    expect(parsed.fps).toBe(25);
    expect(parsed.bitrateKbps).toBe(2500);
    expect(parsed.gop).toBe(50);
    expect(parsed.preset).toBe('veryfast');
    expect(parsed.audioMode).toBe('copy');
    expect(parsed.loop).toBe(true);
  });

  it('rejects an invalid path', () => {
    expect(() => createStreamSchema.parse({ ...base, path: 'has space' })).toThrow();
  });

  it('rejects a missing videoId for file streams', () => {
    expect(() => createStreamSchema.parse({ sourceType: 'file', name: 'x', path: 'x1' })).toThrow();
  });
});

describe('createStreamSchema — external source', () => {
  const base = { sourceType: 'external' as const, name: 'Relay', path: 'relay1' };

  it('allows no publish auth at all', () => {
    const parsed = createStreamSchema.parse(base);
    if (parsed.sourceType !== 'external') throw new Error('expected external');
    expect(parsed.publishUser).toBeUndefined();
    expect(parsed.publishPass).toBeUndefined();
  });

  it('allows publishUser+publishPass together', () => {
    const parsed = createStreamSchema.parse({ ...base, publishUser: 'u', publishPass: 'p' });
    if (parsed.sourceType !== 'external') throw new Error('expected external');
    expect(parsed.publishUser).toBe('u');
    expect(parsed.publishPass).toBe('p');
  });

  it('rejects publishUser without publishPass', () => {
    expect(() => createStreamSchema.parse({ ...base, publishUser: 'u' })).toThrow();
  });

  it('rejects publishPass without publishUser', () => {
    expect(() => createStreamSchema.parse({ ...base, publishPass: 'p' })).toThrow();
  });
});

describe('patchStreamSchema', () => {
  it('accepts an empty patch', () => {
    expect(() => patchStreamSchema.parse({})).not.toThrow();
  });

  it('rejects publishUser/publishPass supplied separately', () => {
    expect(() => patchStreamSchema.parse({ publishUser: 'u' })).toThrow();
    expect(() => patchStreamSchema.parse({ publishPass: 'p' })).toThrow();
  });

  it('accepts publishUser+publishPass together', () => {
    expect(() => patchStreamSchema.parse({ publishUser: 'u', publishPass: 'p' })).not.toThrow();
  });
});

describe('assertCopyCompatible', () => {
  it.each(['h264', 'h265', 'hevc', 'H264'])('accepts %s', (videoCodec) => {
    expect(() => assertCopyCompatible({ videoCodec })).not.toThrow();
  });

  it('rejects an incompatible codec with a 400 AppError hinting at transcode', () => {
    try {
      assertCopyCompatible({ videoCodec: 'vp9' });
      throw new Error('expected assertCopyCompatible to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.statusCode).toBe(400);
      expect(appErr.code).toBe('COPY_INCOMPATIBLE');
      expect(appErr.message).toMatch(/transcode/i);
    }
  });
});

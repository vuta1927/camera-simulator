import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/utils/http-errors';
import {
  PATH_RE,
  assertCopyCompatible,
  createStreamSchema,
  parseExternalPatchInput,
  parseFilePatchInput,
} from '../../src/streams/stream-validation';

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

describe('parseFilePatchInput', () => {
  it('accepts an empty patch', () => {
    expect(() => parseFilePatchInput({})).not.toThrow();
  });

  it('accepts a known field like preset', () => {
    expect(() => parseFilePatchInput({ preset: 'fast' })).not.toThrow();
  });

  it('rejects a non-enum preset value', () => {
    expect(() => parseFilePatchInput({ preset: 'blazing-fast' })).toThrow();
  });

  it('rejects publishUser/publishPass — H2: auth fields must never reach a file stream', () => {
    expect(() => parseFilePatchInput({ publishUser: 'u', publishPass: 'p' })).toThrow();
    expect(() => parseFilePatchInput({ publishUser: 'u' })).toThrow();
  });
});

describe('parseExternalPatchInput', () => {
  it('accepts an empty patch (untouched auth)', () => {
    expect(() => parseExternalPatchInput({})).not.toThrow();
  });

  it('rejects publishUser/publishPass supplied separately', () => {
    expect(() => parseExternalPatchInput({ publishUser: 'u' })).toThrow();
    expect(() => parseExternalPatchInput({ publishPass: 'p' })).toThrow();
  });

  it('accepts publishUser+publishPass together', () => {
    expect(() => parseExternalPatchInput({ publishUser: 'u', publishPass: 'p' })).not.toThrow();
  });

  it('accepts both explicitly null — H2: explicit clear of existing auth', () => {
    const parsed = parseExternalPatchInput({ publishUser: null, publishPass: null });
    expect(parsed.publishUser).toBeNull();
    expect(parsed.publishPass).toBeNull();
  });

  it('rejects one null and one set/omitted', () => {
    expect(() => parseExternalPatchInput({ publishUser: null, publishPass: 'p' })).toThrow();
    expect(() => parseExternalPatchInput({ publishUser: null })).toThrow();
  });

  it('rejects a mode/videoId field — external streams have no file-source fields', () => {
    expect(() => parseExternalPatchInput({ mode: 'copy' })).toThrow();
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

describe('createStreamSchema — whepPreviewTranscode (phase 02)', () => {
  const fileBase = { sourceType: 'file' as const, name: 'Cam', path: 'cam-preview-flag', videoId: 'vid1' };

  it('defaults to false on both branches', () => {
    const file = createStreamSchema.parse(fileBase);
    expect(file.whepPreviewTranscode).toBe(false);
    const ext = createStreamSchema.parse({ sourceType: 'external', name: 'Relay', path: 'relay-x' });
    expect(ext.whepPreviewTranscode).toBe(false);
  });

  it('accepts file + copy + flag', () => {
    const parsed = createStreamSchema.parse({ ...fileBase, mode: 'copy', whepPreviewTranscode: true });
    expect(parsed.whepPreviewTranscode).toBe(true);
  });

  it('rejects file + transcode + flag with the field path', () => {
    const result = createStreamSchema.safeParse({ ...fileBase, mode: 'transcode', whepPreviewTranscode: true });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === 'whepPreviewTranscode')).toBe(true);
    }
  });

  it('accepts external + flag', () => {
    const parsed = createStreamSchema.parse({ sourceType: 'external', name: 'Relay', path: 'relay-y', whepPreviewTranscode: true });
    expect(parsed.whepPreviewTranscode).toBe(true);
  });

  it('rejects a user path ending in -preview (reserved for preview streams)', () => {
    expect(() => createStreamSchema.parse({ ...fileBase, path: 'cam1-preview' })).toThrow();
    expect(() => parseFilePatchInput({ path: 'cam1-preview' })).toThrow();
  });

  it('patch schemas accept the flag on both source types', () => {
    expect(parseFilePatchInput({ whepPreviewTranscode: true })).toEqual({ whepPreviewTranscode: true });
    expect(parseExternalPatchInput({ whepPreviewTranscode: false })).toEqual({ whepPreviewTranscode: false });
  });
});

describe('createStreamSchema — runOnDemand (phase 03)', () => {
  const fileBase = { sourceType: 'file' as const, name: 'Cam', path: 'cam-od', videoId: 'vid1' };

  it('file + runOnDemand accepted; defaults to false', () => {
    expect(createStreamSchema.parse({ ...fileBase, runOnDemand: true }).runOnDemand).toBe(true);
    expect(createStreamSchema.parse(fileBase).runOnDemand).toBe(false);
  });

  it('external + runOnDemand:true rejected with the field path', () => {
    const result = createStreamSchema.safeParse({ sourceType: 'external', name: 'Relay', path: 'relay-od', runOnDemand: true });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.some((i) => i.path[0] === 'runOnDemand')).toBe(true);
  });

  it('external + runOnDemand:false accepted (explicit no-op)', () => {
    expect(createStreamSchema.parse({ sourceType: 'external', name: 'Relay', path: 'relay-od2', runOnDemand: false }).runOnDemand).toBe(false);
  });

  it('file patch accepts the flag', () => {
    expect(parseFilePatchInput({ runOnDemand: true })).toEqual({ runOnDemand: true });
  });
});

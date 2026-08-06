import { describe, expect, it } from 'vitest';
import { PATH_RE } from '../../src/streams/stream-validation';
import { isPreviewPath, previewPathFor, WHEP_PREVIEW_SUFFIX } from '../../src/streams/whep-preview-path';

describe('whep-preview-path', () => {
  it('appends the -preview suffix', () => {
    expect(previewPathFor('cam1')).toBe('cam1-preview');
  });

  it('round-trips through isPreviewPath', () => {
    expect(isPreviewPath(previewPathFor('front-door'))).toBe(true);
  });

  it('does not flag ordinary paths', () => {
    expect(isPreviewPath('cam1')).toBe(false);
    expect(isPreviewPath('preview-cam')).toBe(false); // prefix, not suffix
  });

  it('suffix characters satisfy PATH_RE (MediaMTX path-name constraint)', () => {
    expect(WHEP_PREVIEW_SUFFIX).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(previewPathFor('cam1')).toMatch(PATH_RE);
  });
});

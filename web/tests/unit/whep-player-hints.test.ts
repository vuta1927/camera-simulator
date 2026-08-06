import { describe, expect, it } from 'vitest';
import { whepPlayerHint } from '@/features/streams/whep-player-hints';

describe('whepPlayerHint', () => {
  it('null failure (playing/connecting) -> no hint', () => {
    expect(whepPlayerHint({ failureKind: null, streamMode: 'copy', whepPreviewTranscode: false })).toBeNull();
  });

  it('unsupported -> RTSP fallback hint', () => {
    expect(whepPlayerHint({ failureKind: 'unsupported' })).toContain('RTSP');
  });

  it('codec + h265 -> H.265 browser-support hint', () => {
    expect(whepPlayerHint({ failureKind: 'codec', videoCodec: 'h265' })).toContain('H.265');
  });

  it('h265 hint wins over the preview-transcode hint (priority ordering)', () => {
    const hint = whepPlayerHint({ failureKind: 'codec', videoCodec: 'h265', streamMode: 'copy', whepPreviewTranscode: false });
    expect(hint).toContain('H.265');
    expect(hint).not.toContain('preview transcode');
  });

  it('codec failure on copy mode without preview transcode -> points at the toggle by name', () => {
    expect(whepPlayerHint({ failureKind: 'codec', streamMode: 'copy', whepPreviewTranscode: false })).toContain('Browser preview transcode');
  });

  it('no toggle hint when preview transcode is already enabled', () => {
    expect(whepPlayerHint({ failureKind: 'codec', streamMode: 'copy', whepPreviewTranscode: true })).toBeNull();
  });

  it('no-signal -> nobody-publishing hint', () => {
    expect(whepPlayerHint({ failureKind: 'no-signal' })).toContain('publishing');
  });

  it('http failure on a transcode stream -> no hint (nothing actionable)', () => {
    expect(whepPlayerHint({ failureKind: 'http', streamMode: 'transcode' })).toBeNull();
  });
});

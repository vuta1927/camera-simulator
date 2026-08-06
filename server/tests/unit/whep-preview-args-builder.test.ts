import { describe, expect, it } from 'vitest';
import { buildWhepPreviewArgs } from '../../src/streams/whep-preview-args-builder';

const SOURCE = 'rtsp://127.0.0.1:8554/cam1';
const TARGET = 'rtsp://127.0.0.1:8554/cam1-preview';

function build(overrides: { bitrateKbps?: number | null; fps?: number | null } = {}) {
  return buildWhepPreviewArgs({ sourceRtspUrl: SOURCE, targetRtspUrl: TARGET, ...overrides });
}

/** Returns the value following `flag` in the argv. */
function argAfter(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

describe('buildWhepPreviewArgs', () => {
  it('contains the two load-bearing WebRTC flags: -bf 0 and -profile:v baseline', () => {
    const args = build();
    expect(argAfter(args, '-bf')).toBe('0');
    expect(argAfter(args, '-profile:v')).toBe('baseline');
  });

  it('is video-only (-an) with yuv420p pixel format', () => {
    const args = build();
    expect(args).toContain('-an');
    expect(argAfter(args, '-pix_fmt')).toBe('yuv420p');
  });

  it('applies defaults when bitrate/fps are null: 1500k, 25fps, gop 50', () => {
    const args = build({ bitrateKbps: null, fps: null });
    expect(argAfter(args, '-b:v')).toBe('1500k');
    expect(argAfter(args, '-r')).toBe('25');
    expect(argAfter(args, '-g')).toBe('50');
  });

  it('uses the stream bitrate/fps when set, with 2x bufsize and gop = 2s of frames', () => {
    const args = build({ bitrateKbps: 3000, fps: 30 });
    expect(argAfter(args, '-b:v')).toBe('3000k');
    expect(argAfter(args, '-maxrate')).toBe('3000k');
    expect(argAfter(args, '-bufsize')).toBe('6000k');
    expect(argAfter(args, '-r')).toBe('30');
    expect(argAfter(args, '-g')).toBe('60');
  });

  it('reads the source via -i and publishes the target as the trailing rtsp output', () => {
    const args = build();
    expect(argAfter(args, '-i')).toBe(SOURCE);
    expect(args[args.length - 1]).toBe(TARGET);
    expect(args[args.length - 2]).toBe('rtsp');
    expect(args[args.length - 3]).toBe('-f');
  });

  it('uses TCP RTSP transport for both input and output', () => {
    const args = build();
    expect(args.filter((a) => a === '-rtsp_transport')).toHaveLength(2);
  });
});

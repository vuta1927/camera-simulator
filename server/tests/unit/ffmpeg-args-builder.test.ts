import { describe, expect, it } from 'vitest';
import { buildFfmpegArgs, type BuildFfmpegArgsInput } from '../../src/streams/ffmpeg-args-builder';

/** Minimal valid stream config — individual tests override only the fields under test. */
const BASE: BuildFfmpegArgsInput['stream'] = {
  mode: 'copy',
  videoCodec: 'h264',
  fps: 25,
  bitrateKbps: 2500,
  width: null,
  height: null,
  gop: 50,
  preset: 'veryfast',
  audioMode: 'copy',
  audioBitrateKbps: null,
  loop: true,
};

const INPUT_PATH = 'D:/data/uploads/sample.mp4';
const RTSP_URL = 'rtsp://127.0.0.1:8554/cam1';

function build(overrides: Partial<BuildFfmpegArgsInput['stream']> = {}, extra: Partial<BuildFfmpegArgsInput> = {}): string[] {
  return buildFfmpegArgs({
    stream: { ...BASE, ...overrides },
    inputPath: INPUT_PATH,
    rtspUrl: RTSP_URL,
    ...extra,
  });
}

describe('buildFfmpegArgs', () => {
  it('is pure: identical input produces identical output, no side effects', () => {
    const a = build();
    const b = build();
    expect(a).toEqual(b);
  });

  it('always leads with global flags, loop flag, and input', () => {
    const args = build({ loop: true });
    expect(args.slice(0, 4)).toEqual(['-hide_banner', '-loglevel', 'warning', '-nostdin']);
    expect(args).toContain('-re');
    const iIndex = args.indexOf('-i');
    expect(args[iIndex + 1]).toBe(INPUT_PATH);
    // -stream_loop -1 must appear before -i when loop is on
    expect(args.indexOf('-stream_loop')).toBeLessThan(iIndex);
    expect(args[args.indexOf('-stream_loop') + 1]).toBe('-1');
  });

  it('omits -stream_loop when loop is off', () => {
    const args = build({ loop: false });
    expect(args).not.toContain('-stream_loop');
  });

  it('ends with rtsp_transport tcp, format rtsp, and the rtsp URL', () => {
    const args = build();
    expect(args.slice(-5)).toEqual(['-rtsp_transport', 'tcp', '-f', 'rtsp', RTSP_URL]);
  });

  describe('mode: copy', () => {
    it('uses -c:v copy and emits no transcode-only flags', () => {
      const args = build({ mode: 'copy' });
      expect(args).toEqual(expect.arrayContaining(['-c:v', 'copy']));
      for (const flag of ['-preset', '-tune', '-b:v', '-maxrate', '-bufsize', '-g', '-vf', '-pix_fmt']) {
        expect(args).not.toContain(flag);
      }
    });
  });

  describe('mode: transcode', () => {
    it.each([
      ['h264', 'libx264'],
      ['h265', 'libx265'],
    ] as const)('maps videoCodec %s to encoder %s', (videoCodec, encoder) => {
      const args = build({ mode: 'transcode', videoCodec });
      expect(args).toEqual(expect.arrayContaining(['-c:v', encoder, '-preset', 'veryfast', '-tune', 'zerolatency']));
    });

    it('derives bitrate/maxrate/bufsize/fps/gop from stream config', () => {
      const args = build({ mode: 'transcode', bitrateKbps: 4000, fps: 30, gop: 60 });
      expect(args).toEqual(
        expect.arrayContaining(['-b:v', '4000k', '-maxrate', '4000k', '-bufsize', '8000k', '-r', '30', '-g', '60']),
      );
    });

    it('always sets -pix_fmt yuv420p', () => {
      const args = build({ mode: 'transcode' });
      expect(args).toEqual(expect.arrayContaining(['-pix_fmt', 'yuv420p']));
    });

    it('adds -vf scale when width/height set and differ from source', () => {
      const args = build({ mode: 'transcode', width: 1280, height: 720 }, { sourceWidth: 1920, sourceHeight: 1080 });
      expect(args).toEqual(expect.arrayContaining(['-vf', 'scale=1280:720']));
    });

    it('omits -vf scale when width/height are unset', () => {
      const args = build({ mode: 'transcode', width: null, height: null });
      expect(args).not.toContain('-vf');
    });

    it('omits -vf scale when target resolution equals source resolution (no-op)', () => {
      const args = build({ mode: 'transcode', width: 1920, height: 1080 }, { sourceWidth: 1920, sourceHeight: 1080 });
      expect(args).not.toContain('-vf');
    });

    it('applies default preset/bitrate/fps/gop when fields are null', () => {
      const args = build({
        mode: 'transcode',
        bitrateKbps: null as unknown as number,
        fps: null as unknown as number,
        gop: null as unknown as number,
        preset: null as unknown as string,
      });
      expect(args).toEqual(expect.arrayContaining(['-preset', 'veryfast', '-b:v', '2500k', '-r', '25', '-g', '50']));
    });
  });

  describe('audioMode', () => {
    it('copy → -c:a copy', () => {
      const args = build({ audioMode: 'copy' });
      expect(args).toEqual(expect.arrayContaining(['-c:a', 'copy']));
      expect(args).not.toContain('-an');
    });

    it('aac → -c:a aac -b:a <kbps>k -ac 2, defaulting bitrate to 128k when unset', () => {
      const args = build({ audioMode: 'aac', audioBitrateKbps: null });
      expect(args).toEqual(expect.arrayContaining(['-c:a', 'aac', '-b:a', '128k', '-ac', '2']));
    });

    it('aac → honors an explicit audioBitrateKbps', () => {
      const args = build({ audioMode: 'aac', audioBitrateKbps: 192 });
      expect(args).toEqual(expect.arrayContaining(['-b:a', '192k']));
    });

    it('none → -an only, no other audio flags', () => {
      const args = build({ audioMode: 'none' });
      expect(args).toContain('-an');
      expect(args).not.toContain('-c:a');
    });
  });

  it('covers the full mode × codec × audio × loop matrix without throwing', () => {
    const modes = ['copy', 'transcode'] as const;
    const codecs = ['h264', 'h265'] as const;
    const audioModes = ['copy', 'aac', 'none'] as const;
    const loops = [true, false];

    for (const mode of modes) {
      for (const videoCodec of codecs) {
        for (const audioMode of audioModes) {
          for (const loop of loops) {
            const args = build({ mode, videoCodec, audioMode, loop });
            expect(Array.isArray(args)).toBe(true);
            expect(args.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});

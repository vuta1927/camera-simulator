import { describe, expect, it } from 'vitest';
import { buildFfmpegArgs } from '../../src/streams/ffmpeg-args-builder';
import { buildRunOnDemandCommand, hasUnsafeTokens } from '../../src/streams/run-on-demand-command';

const FFMPEG = 'E:/repos/app/node_modules/ffmpeg-static/ffmpeg.exe';

describe('buildRunOnDemandCommand', () => {
  it('begins with the ffmpeg path and joins args in order', () => {
    const cmd = buildRunOnDemandCommand({ ffmpegPath: FFMPEG, args: ['-re', '-i', 'E:/videos/a.mp4'] });
    expect(cmd).toBe(`${FFMPEG} -re -i E:/videos/a.mp4`);
  });

  it('normalises backslashes to forward slashes', () => {
    const cmd = buildRunOnDemandCommand({ ffmpegPath: 'E:\\bin\\ffmpeg.exe', args: ['-i', 'E:\\videos\\a.mp4'] });
    expect(cmd).toBe('E:/bin/ffmpeg.exe -i E:/videos/a.mp4');
  });

  it('reuses buildFfmpegArgs output verbatim — no duplicated arg logic', () => {
    const args = buildFfmpegArgs({
      stream: { mode: 'copy', videoCodec: null, fps: null, bitrateKbps: null, width: null, height: null, gop: null, preset: null, audioMode: 'copy', audioBitrateKbps: null, loop: true },
      inputPath: 'E:/videos/a.mp4',
      rtspUrl: 'rtsp://127.0.0.1:8554/cam1',
    });
    const cmd = buildRunOnDemandCommand({ ffmpegPath: FFMPEG, args });
    expect(cmd).toBe([FFMPEG, ...args].join(' '));
    expect(cmd).toContain('-c:v copy');
    expect(cmd.endsWith('rtsp://127.0.0.1:8554/cam1')).toBe(true);
  });

  it('transcode config passes through unchanged (h265 + bitrate)', () => {
    const args = buildFfmpegArgs({
      stream: { mode: 'transcode', videoCodec: 'h265', fps: 30, bitrateKbps: 4000, width: null, height: null, gop: 60, preset: 'fast', audioMode: 'none', audioBitrateKbps: null, loop: false },
      inputPath: 'E:/videos/b.mp4',
      rtspUrl: 'rtsp://127.0.0.1:8554/cam2',
    });
    const cmd = buildRunOnDemandCommand({ ffmpegPath: FFMPEG, args });
    expect(cmd).toContain('libx265');
    expect(cmd).toContain('-b:v 4000k');
  });
});

describe('hasUnsafeTokens', () => {
  it('flags a space-containing input path (the real Windows hazard: C:/Users/Vu Tran/…)', () => {
    const unsafe = hasUnsafeTokens({ ffmpegPath: FFMPEG, args: ['-i', 'C:/Users/Vu Tran/videos/a.mp4'] });
    expect(unsafe).toEqual(['C:/Users/Vu Tran/videos/a.mp4']);
  });

  it('flags a space-containing ffmpeg path', () => {
    const unsafe = hasUnsafeTokens({ ffmpegPath: 'C:/Program Files/ffmpeg/ffmpeg.exe', args: ['-i', 'E:/a.mp4'] });
    expect(unsafe).toEqual(['C:/Program Files/ffmpeg/ffmpeg.exe']);
  });

  it('returns [] for clean input', () => {
    expect(hasUnsafeTokens({ ffmpegPath: FFMPEG, args: ['-re', '-i', 'E:/videos/a.mp4'] })).toEqual([]);
  });
});

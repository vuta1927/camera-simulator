import type { Stream } from '../db/schema';

export interface BuildFfmpegArgsInput {
  stream: Pick<
    Stream,
    'mode' | 'videoCodec' | 'fps' | 'bitrateKbps' | 'width' | 'height' | 'gop' | 'preset' | 'audioMode' | 'audioBitrateKbps' | 'loop'
  >;
  inputPath: string;
  rtspUrl: string;
  /** Source resolution, used only to skip a no-op `-vf scale` when target == source. */
  sourceWidth?: number;
  sourceHeight?: number;
}

const DEFAULT_BITRATE_KBPS = 2500;
const DEFAULT_FPS = 25;
const DEFAULT_GOP = 50;
const DEFAULT_PRESET = 'veryfast';
const DEFAULT_AUDIO_BITRATE_KBPS = 128;

/**
 * Builds the ffmpeg argv for a file-source stream. Pure — no fs, no env
 * reads, no process spawning. Output order matches phase-03 spec exactly:
 * global flags → input → video codec → audio codec → RTSP output.
 */
export function buildFfmpegArgs({ stream, inputPath, rtspUrl, sourceWidth, sourceHeight }: BuildFfmpegArgsInput): string[] {
  const args: string[] = ['-hide_banner', '-loglevel', 'warning', '-nostdin', '-re'];
  if (stream.loop) args.push('-stream_loop', '-1');
  args.push('-i', inputPath);

  if (stream.mode === 'copy') {
    args.push('-c:v', 'copy');
  } else {
    const codec = stream.videoCodec === 'h265' ? 'libx265' : 'libx264';
    const bitrateKbps = stream.bitrateKbps ?? DEFAULT_BITRATE_KBPS;
    const fps = stream.fps ?? DEFAULT_FPS;
    const gop = stream.gop ?? DEFAULT_GOP;
    const preset = stream.preset ?? DEFAULT_PRESET;

    args.push('-c:v', codec, '-preset', preset, '-tune', 'zerolatency');
    args.push('-b:v', `${bitrateKbps}k`, '-maxrate', `${bitrateKbps}k`, '-bufsize', `${bitrateKbps * 2}k`);
    args.push('-r', String(fps), '-g', String(gop));

    const targetsSourceResolution = stream.width === sourceWidth && stream.height === sourceHeight;
    if (stream.width != null && stream.height != null && !targetsSourceResolution) {
      args.push('-vf', `scale=${stream.width}:${stream.height}`);
    }
    args.push('-pix_fmt', 'yuv420p');
  }

  if (stream.audioMode === 'copy') {
    args.push('-c:a', 'copy');
  } else if (stream.audioMode === 'aac') {
    const audioBitrateKbps = stream.audioBitrateKbps ?? DEFAULT_AUDIO_BITRATE_KBPS;
    args.push('-c:a', 'aac', '-b:a', `${audioBitrateKbps}k`, '-ac', '2');
  } else {
    args.push('-an');
  }

  args.push('-rtsp_transport', 'tcp', '-f', 'rtsp', rtspUrl);
  return args;
}

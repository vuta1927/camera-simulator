export interface BuildWhepPreviewArgsInput {
  /** The primary path's local RTSP URL the preview re-encodes from. */
  sourceRtspUrl: string;
  /** The `{path}-preview` local RTSP URL the preview publishes to. */
  targetRtspUrl: string;
  bitrateKbps?: number | null;
  fps?: number | null;
}

const DEFAULT_BITRATE_KBPS = 1500;
const DEFAULT_FPS = 25;

/**
 * Builds the ffmpeg argv for the WHEP preview transcode. Pure — no fs, no
 * env reads. The two load-bearing flags are `-profile:v baseline` and
 * `-bf 0`: WebRTC deliberately excludes B-frames and browsers reject them,
 * which is the whole reason this second encode exists. Video-only (`-an`) —
 * WebRTC audio requires Opus and AAC does not negotiate; a documented
 * limitation rather than an extra Opus encode (KISS).
 */
export function buildWhepPreviewArgs({ sourceRtspUrl, targetRtspUrl, bitrateKbps, fps }: BuildWhepPreviewArgsInput): string[] {
  const rate = bitrateKbps ?? DEFAULT_BITRATE_KBPS;
  const frameRate = fps ?? DEFAULT_FPS;
  const gop = Math.round(frameRate * 2);

  return [
    '-hide_banner', '-loglevel', 'warning', '-nostdin',
    '-rtsp_transport', 'tcp', '-i', sourceRtspUrl,
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
    '-profile:v', 'baseline', '-level', '3.1', '-bf', '0', '-pix_fmt', 'yuv420p',
    '-g', String(gop), '-r', String(frameRate),
    '-b:v', `${rate}k`, '-maxrate', `${rate}k`, '-bufsize', `${rate * 2}k`,
    '-an',
    '-rtsp_transport', 'tcp', '-f', 'rtsp', targetRtspUrl,
  ];
}

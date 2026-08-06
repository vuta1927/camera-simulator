/** Uploaded video library entry, as returned by the API. */
export interface VideoDto {
  id: string;
  originalName: string;
  sizeBytes: number;
  durationSec: number;
  videoCodec: string;
  audioCodec: string | null;
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  createdAt: number;
  /** Number of streams currently referencing this video. */
  usedByStreamCount: number;
}

/** Technical metadata extracted from a video file via ffprobe. */
export interface VideoProbe {
  videoCodec: string;
  audioCodec: string | null;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  bitrateKbps: number;
}

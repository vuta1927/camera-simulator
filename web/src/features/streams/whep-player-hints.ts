import type { StreamMode, VideoCodec } from '@shared/stream-types';
import type { WhepFailureKind } from '@/lib/whep-client';

export interface WhepHintInput {
  failureKind: WhepFailureKind | null;
  streamMode?: StreamMode;
  videoCodec?: VideoCodec | null;
  whepPreviewTranscode?: boolean;
}

/**
 * Pure mapping from a WHEP failure + stream config to a user-facing hint.
 * Priority order matters: browser-capability problems outrank stream-config
 * ones, and no hint is shown once preview transcode is already enabled
 * (nothing actionable left to suggest).
 */
export function whepPlayerHint({ failureKind, streamMode, videoCodec, whepPreviewTranscode }: WhepHintInput): string | null {
  if (failureKind === null) return null;
  if (failureKind === 'unsupported') {
    return 'This browser does not support WebRTC playback — use the RTSP URL in VLC/ffplay instead.';
  }
  if (failureKind === 'codec' && videoCodec === 'h265') {
    return 'H.265 over WebRTC is only supported by Chrome on Windows — use H.264 or the RTSP URL.';
  }
  if ((failureKind === 'codec' || failureKind === 'http' || failureKind === 'network') && streamMode === 'copy' && !whepPreviewTranscode) {
    return 'Sources with B-frames may not preview over WebRTC — enable "Browser preview transcode" on this stream (RTSP output is unaffected).';
  }
  if (failureKind === 'no-signal') {
    return 'Path is registered but nobody is publishing yet.';
  }
  return null;
}

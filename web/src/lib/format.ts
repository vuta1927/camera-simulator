/** Formatting helpers for machine values — always rendered in JetBrains Mono per design guidelines §2. */

/** 812 MB / 3.1 GB — binary-ish display with one decimal above MB. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 'B';
  for (const next of units) {
    if (value < 1024) break;
    value /= 1024;
    unit = next;
  }
  return `${value >= 100 || unit === 'KB' ? Math.round(value) : value.toFixed(1)} ${unit}`;
}

/** 04:12 or 1:04:12 for durations in seconds. */
export function formatDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return '—';
  const sec = Math.round(totalSec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 4 Mbps / 800 kbps from a kbps value. */
export function formatBitrate(kbps: number): string {
  if (!Number.isFinite(kbps) || kbps <= 0) return '—';
  if (kbps >= 1000) {
    const mbps = kbps / 1000;
    return `${Number.isInteger(mbps) ? mbps : mbps.toFixed(1)} Mbps`;
  }
  return `${kbps} kbps`;
}

/** 1080p-style short label from height, falling back to WxH when non-standard. */
export function formatResolution(width: number | null, height: number | null): string | null {
  if (!height) return null;
  const standard = [480, 576, 720, 1080, 1440, 2160];
  if (standard.includes(height)) return `${height}p`;
  return width ? `${width}×${height}` : `${height}p`;
}

/** H.264 / H.265 chip label from codec identifiers (h264, hevc…). */
export function formatCodec(codec: string | null): string | null {
  if (!codec) return null;
  const map: Record<string, string> = { h264: 'H.264', h265: 'H.265', hevc: 'H.265', av1: 'AV1', vp9: 'VP9', aac: 'AAC' };
  return map[codec.toLowerCase()] ?? codec.toUpperCase();
}

/** ISO date (yyyy-mm-dd) from an epoch-ms timestamp — used for "uploaded 2026-08-01". */
export function formatDate(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(0, 10);
}

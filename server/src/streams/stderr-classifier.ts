export type StderrClassification = 'warn' | 'error' | null;

const ERROR_PATTERN = /\b(error|failed|invalid|cannot|denied|no such file|connection refused)\b/i;
const WARN_PATTERN = /\b(warn|deprecated|discontinuity|non-monotonous|buffer)\b/i;

/**
 * Classifies one ffmpeg stderr line for the event log. Most stderr output
 * (progress reporting, codec banners under `-loglevel warning`) is routine
 * noise and returns `null` — only lines worth surfacing to the UI event
 * timeline are classified.
 */
export function classifyStderrLine(line: string): StderrClassification {
  if (ERROR_PATTERN.test(line)) return 'error';
  if (WARN_PATTERN.test(line)) return 'warn';
  return null;
}

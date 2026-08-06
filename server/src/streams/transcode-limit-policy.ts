/**
 * Pure decision logic for the concurrent-transcode limit. `warn` (default)
 * matches the documented "soft limit" intent: the start proceeds and a
 * warn-level stream event is logged. `reject` preserves the original hard
 * 409 behaviour for deployments that need it (`TRANSCODE_LIMIT_POLICY=reject`).
 */
export type TranscodeLimitPolicy = 'warn' | 'reject';

export type LimitDecision =
  | { allow: true; warning: string | null }
  | { allow: false; message: string };

export function decideTranscodeLimit(input: {
  mode: 'copy' | 'transcode';
  activeTranscodes: number;
  limit: number;
  policy: TranscodeLimitPolicy;
}): LimitDecision {
  const { mode, activeTranscodes, limit, policy } = input;
  if (mode !== 'transcode' || activeTranscodes < limit) {
    return { allow: true, warning: null };
  }
  if (policy === 'reject') {
    return { allow: false, message: `Max concurrent transcodes (${limit}) reached` };
  }
  return { allow: true, warning: `Concurrent transcode limit (${limit}) exceeded — CPU may saturate` };
}

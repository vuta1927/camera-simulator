/**
 * Pure helpers for MediaMTX's native `runOnDemand` path option (phase 03,
 * Branch B — chosen by spike: a reader on an idle `source: publisher` path
 * gets an instant 404, so an app-level reader watcher can never fire).
 *
 * MediaMTX executes the command string by splitting on spaces — there is no
 * quoting mechanism. A token containing whitespace (e.g. a video under
 * `C:\Users\Vu Tran\…`) silently never spawns (spike-verified), so callers
 * MUST check `hasUnsafeTokens` first and fall back to always-on mode.
 */
export interface RunOnDemandCommandInput {
  ffmpegPath: string;
  args: string[];
}

/** Tokens that would be split/mangled by MediaMTX's space-tokenised command parsing. */
export function hasUnsafeTokens({ ffmpegPath, args }: RunOnDemandCommandInput): string[] {
  return [ffmpegPath, ...args].filter((token) => /\s/.test(token));
}

/**
 * Joins the ffmpeg binary + argv into MediaMTX's space-separated command
 * string. Backslashes are normalised to forward slashes (equivalent on
 * Windows, avoids any escaping ambiguity in the YAML-ish config value).
 */
export function buildRunOnDemandCommand({ ffmpegPath, args }: RunOnDemandCommandInput): string {
  return [ffmpegPath, ...args].map((token) => token.replace(/\\/g, '/')).join(' ');
}

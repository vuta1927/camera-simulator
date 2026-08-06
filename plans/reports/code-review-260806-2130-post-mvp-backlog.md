# Code Review — Post-MVP Backlog (b68ba17^..HEAD)

Reviewer: code-reviewer · 2026-08-06 · Plan: `plans/260806-1948-post-mvp-backlog/`

## Scope
- 5 commits: paths pagination + transcode policy (b68ba17), WHEP preview transcode (7dfa2a8), runOnDemand (273dc88), TLS artifact untrack (ae1f863), light theme + Firefox WHEP (9bdb1c8). ~3.7k insertions, 78 files.
- Tests re-run locally: **190 server + 14 web = 204 green** (verified).
- Plan TODO lists: all 4 phase files marked complete; plan.md status consistent with implementation.

## Overall Assessment
High quality. Pure-function seams (`run-on-demand-command`, `transcode-limit-policy`, `whep-preview-args-builder`, `theme-storage`, `whep-player-hints`) are well-factored and unit-tested. Comments carry spike evidence (RE2 lookahead, addPath non-idempotency, MediaMTX space-tokenisation) — excellent institutional memory. No Critical findings. A handful of Medium correctness gaps, mostly narrow races and one UX/docs mismatch.

## Critical
None.

## High
None blocking. Closest candidate downgraded to Medium (M1) because the primary on-demand use case (external RTSP viewers) works as designed.

## Medium

**M1 — On-demand preview cascade unreachable from the app's own UI (docs mismatch)**
`web/src/features/streams/stream-card.tsx:82` / `stream-detail-page.tsx:100`: `WhepPlayer active={stream.status === 'RUNNING'}` and `StreamPreviewFrame` only renders children when `RUNNING`. An armed on-demand stream sits in `WAITING`, so the browser never attaches → the documented cascade ("browser → preview ffmpeg → primary ffmpeg", `docs/system-architecture.md` and `on-demand-arming.ts:61-68`) can never fire from this UI. Only an external RTSP/WHEP client hitting MediaMTX directly wakes the stream. Feature works for its stated CPU-saving purpose, but the cascade path is effectively dead code from the app's perspective and the docs imply otherwise. Fix options: activate the player on `WAITING` for on-demand streams (WHEP reader on a runOnDemand path waits in DESCRIBE per the spike), or correct the docs.

**M2 — `use-whep-session.ts:112` stale `lastGoodUrlRef` across URL change**
`lastGoodUrlRef` persists across effect re-runs but is never invalidated when `whepUrl`/`fallbackUrl` props change. Concrete failure: user enables `whepPreviewTranscode` on a running stream → DTO's `whepPreviewPath` appears → `useWhepUrl` yields the new `-preview` URL → effect re-runs → `connect(lastGoodUrlRef.current ?? whepUrl)` reconnects to the **old primary path URL** (still valid, handshake succeeds, ref reaffirmed). Player silently keeps previewing the primary path — the B-frame failure the toggle was meant to fix persists until unmount or manual Retry. Fix: reset the ref in the effect when the URL pair differs from the one the ref was captured against (store `{url, forUrl}`), or key it off `whepUrl`.

**M3 — `whep-preview-manager.ts:122` addPath-failure path skips the generation guard → possible double spawn**
`spawnPreview` checks `entry.generation !== myGeneration` only on the success path (line 125). On `addPath` failure it calls `handlePreviewExit` unconditionally, which schedules `restartTimer → spawnPreview(entry)`; that later invocation re-reads `entry.generation` fresh and passes the guard. Race: attempt A in-flight awaiting `addPath` → `start()` supersedes (gen+1, clearTimers, new startTimer) → A's addPath rejects → retry scheduled → both the new generation's spawn and A's retry can each spawn an ffmpeg; the second overwrites `entry.proc`, orphaning the first from restart tracking (it stays in the PID kill-registry, so no orphan at shutdown, but two publishers contend for the preview path until MediaMTX kicks one). Narrow window; fix is one line: guard `handlePreviewExit` (or the failure branch) with the same generation check.

**M4 — `stream-runtime-registry.ts:101` on-demand rule masks fallback crash-loop as WAITING**
`if (stream.runOnDemand && rt.pid === null) return ready ? 'RUNNING' : 'WAITING'`. The `pid === null` guard correctly detects the unsafe-token always-on fallback *while its ffmpeg is alive* — but when that fallback process crashes, `pid` returns to `null` and the stream reports `WAITING` (instead of `STARTING` during backoff, and instead of `ERROR` after `retries > MAX_RETRIES`). A runOnDemand-flagged stream whose fallback ffmpeg is in a permanent crash loop shows "armed, waiting for viewer" forever. Disambiguate via `rt.retries > 0 || rt.lastExitCode !== null` (fallback has process history; a genuinely armed path has none), or record the fallback decision in the registry.

**M5 — Preview transcodes count toward the limit but are never themselves gated**
`stream-actions.ts:67-75`: `decideTranscodeLimit` only fires for `mode === 'transcode'` primaries. Starting a copy-mode stream with `whepPreviewTranscode` (or an external+preview stream) spawns a preview encoder with no limit check even under `TRANSCODE_LIMIT_POLICY=reject` — N copy+preview streams can exceed `MAX_CONCURRENT_TRANSCODES` unboundedly; they then block *primary* transcode starts via `countActiveTranscodes`. Docs say previews "count toward" the limit, which is true, but the asymmetry (counted, never rejected/warned) is undocumented. Low urgency under the default `warn` policy.

## Low

**L1 — `stream-actions.ts:96` + `whep-preview-manager.ts:74` fire-and-forget preview arming races stop**
On-demand preview arming is `void import(...).then(arm...)`. A fast `stopStream` deletes the preview path, then the still-in-flight `armOnDemandPreviewPath` re-adds it → an armed runOnDemand preview path survives the stop; a later viewer on `{path}-preview` makes MediaMTX spawn a preview ffmpeg that 404-loops against the deleted primary (bounded by `runOnDemandRestart` + viewer departure). Same-shape smaller race in non-on-demand `spawnPreview`: `stop()`'s `deletePath` can lose to an in-flight `addPath`, leaving an orphan (anonymously publishable) preview path. Await the arming promise in the entry, or store it and have `stop()` await it before `deletePath`.

**L2 — `loop=false` + runOnDemand loses natural-stop semantics**
`on-demand-arming.ts:94` sets `runOnDemandRestart: true` unconditionally. Always-on mode: non-loop file ends → exit 0 → natural-stop → `desiredState=stopped`. On-demand: MediaMTX restarts the command while a viewer remains attached — the file replays indefinitely; `desiredState` never flips. Behavior divergence not listed under "Lost capabilities" in `docs/system-architecture.md`. Consider documenting or rejecting `runOnDemand && !loop`.

**L3 — Private key `auto.key` remains in git history**
ae1f863 untracked `auto.crt`/`auto.key`, but 273dc88 committed them; both are recoverable from history. MediaMTX-generated self-signed local artifacts → low impact, but the key should be considered burned: delete the on-disk pair so MediaMTX regenerates, or history-rewrite if this repo ever goes public.

**L4 — `whep-preview-manager.ts:22` env read bypasses the zod env schema**
`WHEP_PREVIEW_START_DELAY_MS` via raw `process.env` (`Number(...)` → `NaN` if garbage → `setTimeout(NaN)` fires immediately). Comment says tests-only; fine, but a `?? 2000` doesn't guard `NaN`. Trivial.

**L5 — `encoding-fieldset.tsx` TranscodeCapacityHint undercounts vs server**
Client hint counts only primary `mode==='transcode' && RUNNING` streams; server's `countActiveTranscodes` adds live previews. Hint can show "3 of 4" while server sees 5. Client-side display only.

**L6 — `whep-preview-manager.ts` at 203 LOC**
Marginally over the 200-line standard. The on-demand branch of `start()` (lines 70-78) could move to a small module alongside `removeManaged`, but not worth churn now.

## Security Review
- **runOnDemand command injection**: clean. Every token is server-controlled or enum/regex-validated: `ffmpegPath` from `verifyBinaries()` (env/setup), `storedPath` = `uploadsDir/nanoid + sanitized ext` (`upload-handler.ts:29-31` — user filename never reaches the path), stream `path` via `PATH_RE ^[a-zA-Z0-9_-]{1,64}$`, `preset` enum, numerics via zod. `hasUnsafeTokens` whitespace guard is a correctness guard, not the injection defense — and none is needed given the validation chain. Backslash→slash normalisation is safe for these inputs.
- **Anonymous publish to preview paths**: explicitly documented in `docs/system-architecture.md` ("consistent with the existing model"). Acceptable for a LAN tool; note an on-network attacker can publish spoofed video to `{path}-preview` of an auth'd stream (the preview path is in the anonymous allow-list by necessity). Documented trade-off — no action required, but worth a line in the auth docs if threat model tightens.
- No secrets in commands, logs, or DTOs (`publishPass?: never` preserved). SDP/WHEP error bodies truncated to 120 chars before surfacing.

## Regression Check (runOnDemand=false / whepPreviewTranscode=false)
- `deriveStatus`: `runOnDemand` optional in context; falsy → identical rule path. `derive-status.test.ts` covers always-on regression.
- `previewManager.start` returns immediately when flag off; `stop`/`removeManaged` no-op on missing entry. `startFileStream`/`stopStream`/reconcile flow for legacy streams byte-equivalent apart from the added no-op calls and the `decideTranscodeLimit` refactor (warn default **changes** prior hard-409 behavior — intentional, documented, `reject` restores it; flagging as deliberate behavior change, not regression).
- PATCH stop→apply→restart: `stopStream` reads pre-patch row (correct path/flags for teardown); on-demand path deletion uses pre-patch `runOnDemand`. Rename leaves no stale primary path; stale **preview** path after rename is covered because `previewManager.stop` (invoked by `stopStream`) deletes it pre-rename.
- Shutdown ordering `index.ts:55-60`: poller → previews (readers) → primaries → mediamtx → killAllRegistered. Correct; preview PIDs registered in kill-registry (`registerChild` at spawn).
- `listPaths` termination: 0-based paging, dedupe-by-name, three exit conditions + 20-page hard cap. Sound including hypothetical 1-based server.
- `addPath`+`patchPath` arming idempotency: correct given documented addPath 400-means-exists semantics; patch overwrites stale conf.
- Web teardown contract: `use-whep-session` preserves the original effect verbatim (cancelled flag, abort, DELETE, `srcObject=null`); additions (feature detection, `lastGoodUrlRef`) are strict supersets except M2.
- Form mappings complete: `STREAM_FORM_DEFAULTS`, `streamToFormValues`, `toCreateStreamInput` (incl. transcode→preview-drop mirror of server rule), `toPatchStreamInput` via create-mapper, `FORM_FIELDS` updated. External patch never sends `runOnDemand` (server `.strict()` would 400) — verified absent.
- Theme: matchMedia listener added/removed symmetrically, gated on `preference === 'system'`; pre-paint inline script mirrors `theme-storage` key/rules; storage access throw-tolerant.

## Positive Observations
- Spike-evidence comments (RE2 lookahead failure, addPath non-idempotency, MediaMTX tokenisation) prevent future re-litigation.
- `unsafe-token → always-on fallback` is a thoughtful Windows-reality guard with user-visible error events.
- Generation counter + `manualStop` + timer-clearing in preview manager mirrors the proven primary-manager pattern (one gap: M3).
- Reconcile path covers boot + MediaMTX recovery for all three stream flavors; unconditional `syncPublishAuth` after reconcile is right.
- ae1f863's prompt untracking of TLS artifacts (though see L3).

## Recommended Actions (priority order)
1. M2: invalidate `lastGoodUrlRef` on URL change — small, user-visible bug.
2. M3: add generation guard to the addPath-failure retry path — one line.
3. M4: disambiguate fallback crash-loop from armed WAITING in `deriveStatus`.
4. M1: decide — activate WHEP player on `WAITING` for on-demand streams, or fix docs.
5. L1/L2/M5: document or harden as follow-ups; L3: regenerate local TLS pair.

## Metrics
- Tests: 204/204 green (re-run). New coverage: 9 new test files across pagination, limit policy, preview, on-demand, status, validation, theme, hints.
- Lint/type: not re-run separately (vitest transform passed; no compile errors).
- File size: 1 file marginally over 200 LOC (whep-preview-manager, 203).

## Unresolved Questions
1. M1: is "on-demand wake only via external viewers" the intended product scope, or should the app UI's preview participate?
2. Does MediaMTX v1.20.0 exec runOnDemand via `/bin/sh -c` on POSIX (vs direct exec)? Irrelevant to injection given fully-validated tokens, but affects whether the "space-tokenised" comment is Windows-specific.
3. `TRANSCODE_LIMIT_POLICY=warn` default silently changes prior 409 behavior for existing deployments — acceptable, or worth a changelog/BREAKING note?

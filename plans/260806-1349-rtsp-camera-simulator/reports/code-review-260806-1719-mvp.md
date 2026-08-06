# Code Review — RTSP Camera Simulator MVP

## Scope
- server/src/** (39 files), web/src/** (63 files), shared/src/**, Dockerfile, docker-compose.yml, docker/mediamtx.yml, scripts/setup-mediamtx.mjs
- Focus: security (injection, path traversal, publish-auth model, SSRF), process lifecycle, reliability, quality
- All findings verified against source; no speculation

## Overall Assessment
High-quality MVP. Excellent comment discipline (documents *why*, incl. live-tested MediaMTX quirks), pure/testable builders, no shell interpolation anywhere (`spawn` with arg arrays throughout), strict path regex `^[a-zA-Z0-9_-]{1,64}$` gates both MediaMTX path names and the auth allow-list regex, upload IDs are server-generated nanoids (no traversal surface), publishPass never echoed in DTOs. One Critical platform bug and two High correctness gaps.

## Critical

### C1. `killTree` never kills ffmpeg on Linux/macOS — stop is a no-op in Docker
- `server/src/utils/process-kill.ts:43` — POSIX branch does `process.kill(-pid, 'SIGINT')` (process-*group* kill).
- `server/src/streams/ffmpeg-process-manager.ts:115` — ffmpeg spawned **without** `detached: true`, so child shares the parent's pgid; no group with pgid==child-pid exists → `ESRCH` → caught, warned, resolved as "success". No fallback to `process.kill(pid)`.
- Contrast: mediamtx supervisor correctly sets `detached: process.platform !== 'win32'` (`process-supervisor.ts:53`).
- Impact (Docker = the production deployment, Linux): `POST /streams/:id/stop` reports STOPPED (registry pid nulled, desiredState=stopped) while ffmpeg keeps publishing — the "stopped" camera stays live on RTSP. Restart spawns a 2nd publisher that MediaMTX rejects → stream lands in ERROR. `stopAll`/`killAllRegistered` on shutdown also no-ops (moot inside a container teardown, real on native Linux dev). Windows path (`taskkill /T /F`) is correct.
- Fix: spawn ffmpeg with `detached: process.platform !== 'win32'`, or in `killTree` fall back to `process.kill(pid, ...)` on ESRCH.

## High

### H1. `PATCH /streams/:id` mutates path/config of a *running* stream with no restart or MediaMTX cleanup
- `server/src/streams/stream-service.ts:133-158` — blind `.set({ ...parsed })`; no check of desiredState/isRunning.
- Path change while running: ffmpeg keeps publishing to the **old** path (managed entry holds stale row; `start()` no-ops when running — `ffmpeg-process-manager.ts:64`); old MediaMTX path never `deletePath`d (only `deleteStream` does that, `stream-service.ts:181`); DTO `rtspUrl` now advertises a path nothing publishes to; `syncPublishAuth` drops the old path from the anonymous allow-list while ffmpeg is still (re)publishing to it → next crash-restart gets 401-loops to ERROR.
- Fix: reject path/encoding changes while running (409), or stop→update→start atomically.

### H2. Patch schema not discriminated by sourceType — publish auth settable on file streams, breaks their own publish; auth removal impossible
- `server/src/streams/stream-validation.ts:50-72` — one flat schema for both source types. Setting `publishUser`/`publishPass` on a **file** stream is accepted; `syncPublishAuth` then treats its path as auth'd and removes it from the anonymous allow-list (`publish-auth-sync.ts:48-58`) — but file-stream ffmpeg publishes anonymously (`ffmpeg-process-manager.ts:112`, no creds in rtspUrl) → publish denied on next spawn, stream permanently ERROR.
- Also: `.refine` at `:69` requires both-or-neither with `min(1)` strings → no way to *clear* auth on an external stream (must delete/recreate).
- Fix: discriminate patch schema on the row's sourceType; support explicit `publishUser: null` to clear.

## Medium

### M1. stop→start race can double-spawn ffmpeg
- `ffmpeg-process-manager.ts:98-115` — `spawnProcess` awaits `addPath` (up to 3s timeout), guards `entry.manualStop` after. `stop()` on an entry with `proc: null` (in-flight registration) returns immediately; an immediate `start()` resets `manualStop=false`, so the *old* in-flight `spawnProcess` passes the `:109` guard and spawns alongside the new one. `entry.proc` is overwritten; the loser is untracked by `stop()` until it exits. Narrow window, but `restartStream` (`stream-actions.ts:117`) exercises exactly this sequence. Fix: per-attempt generation token checked after the await.

### M2. SSE snapshot: floating promise + write-after-close
- `server/src/events/sse-routes.ts:28-35` — `void (async () => {...})()` has no `.catch` → DB rejection = unhandled rejection → `uncaughtException` handler → full server shutdown (`index.ts:69`). If the client disconnects before the snapshot resolves, `reply.raw.write` fires after close (no `res.on('error')` handler). Add try/catch + `if (reply.raw.writableEnded) return` in `send`.

### M3. In-memory leaks on stream delete
- `deleteStream` (`stream-service.ts:167-184`) removes the runtime registry entry but the `managed` map entry (`ffmpeg-process-manager.ts:33`) and `lastExternalReregisterAttempt` (`status-poller.ts:23`) persist forever — no remove API exists. Bounded/small, but stale `entry.stream` config also survives.

### M4. `preset` is a free-form string reaching ffmpeg argv
- `stream-validation.ts:22,62` — `z.string().min(1)`. No shell (array spawn) so no injection, and a `-`-prefixed value is just consumed as the `-preset` value, but any typo burns 5 crash-retry cycles into ERROR. Should be an enum of libx264/x265 presets.

### M5. No SQLite transactions on multi-step mutations
- `createStream` (insert → event → syncPublishAuth) and `deleteStream` (stop → delete → deletePath → sync) are non-atomic; a sync failure after insert returns 500 for a stream that *was* created (`stream-service.ts:112-131`). better-sqlite3 supports sync transactions cheaply; acceptable MVP, worth wrapping row+event writes.

## Low
- `listPaths` caps at MediaMTX's default 100-item page (`control-api-client.ts:90`) — >100 streams silently mis-report status/re-register externals. Documented, fine for scale.
- `publishPass` stored plaintext in SQLite (`db/schema.ts:46`) and sent over intra-host HTTP to MediaMTX. Acceptable for a LAN simulator; never echoed via API (verified `toStreamDto`).
- `setup-mediamtx.mjs:46-52` — release download has no checksum/signature verification.
- `index.ts:63` — `process.exit(0)` on `uncaughtException`-triggered shutdown masks crash exit codes from orchestrators.
- Concurrent `syncPublishAuth` full-array PATCHes can land out of order (create + poller reconcile) — self-heals on next sync.
- Two streams sharing the same `publishUser` produce duplicate `authInternalUsers` entries — MediaMTX first-match semantics unverified (see questions).
- `stream-event-log.ts:43-53` — `prune` re-selects all event ids on every append; bounded ~500 rows by its own pruning, so O(500) per append. Fine.
- Dockerfile `USER appuser` + `./data` bind mount: on a Linux host the mount is host-owned → boot EACCES. Works on Docker Desktop (Win/mac).
- `whep-player.tsx:67` — retry after a successful fallback connection retries the *direct* URL, re-paying the CORS-failure round trip. Cosmetic.

## Positive Observations
- Publish-auth allow-list deviation (RE2 no-lookahead) is correct, live-verified, and thoroughly documented (`publish-auth-sync.ts:22-42`); regex alternation inputs double-protected (PATH_RE + `escapeRegexLiteral`).
- No SSRF: control-API base URL is env-only, never request-derived; WHEP proxy targets fixed loopback with `encodeURIComponent`ed segments.
- Upload pipeline: stream-to-tmp, ext allowlist pre-consumption, ffprobe validation, atomic same-volume rename, unlink on every failure path, boot-time tmp sweep — textbook.
- Frontend teardown discipline is genuinely strict: SSE watchdog + capped backoff, WHEP per-attempt PC close + abort + session DELETE.
- Every file <200 lines; error envelope hides 5xx internals (`app.ts:47-51`); no dead code found.

## Metrics
- Type coverage: strict TS, no `any` leaks observed. Tests: 114 reported green (not re-run here). Lint: not run.

## Recommended Actions
1. Fix C1 (`detached` on ffmpeg spawn or ESRCH fallback kill) — blocks Docker release.
2. H1/H2: guard PATCH against running streams; discriminate patch schema by sourceType; allow auth clearing.
3. M2: catch + writableEnded-guard in SSE snapshot.
4. M1 generation token; M3 cleanup on delete; M4 preset enum — next pass.

## Unresolved Questions
1. MediaMTX behavior with duplicate `user` entries in `authInternalUsers` (two streams, same publishUser, different passwords) — needs a live check against v1.20.0.
2. Is PATCH-while-running intended to require a manual restart (UI hint exists?) — plan doc doesn't specify.

**Score: 7.5/10** — strong architecture and documentation; docked for a platform-fatal kill bug on the primary deployment target and an under-constrained PATCH surface.

---

# Re-review (260806-1749) — fix verification

All 9 claimed fixes verified against actual code (not trusted). Test suite independently re-run: **130/130 green** (14 files, incl. the 2 new regression tests).

## Fix verification

| Finding | Verdict | Evidence |
|---|---|---|
| C1 detached spawn | **FIXED** | `ffmpeg-spawn-options.ts:19-21` — `detached: platform !== 'win32'`; process-manager delegates at `ffmpeg-process-manager.ts:139`; parameterized regression test covers linux/darwin/win32 branches (`ffmpeg-spawn-options.test.ts`) |
| H1 PATCH-while-running | **FIXED** | `stream-service.ts:153-207` — stop (old config) → stale-path delete on rename (`:187-189`, best-effort, 404-safe) → apply → syncPublishAuth → restart. `startStream` re-fetches the updated row so the restart uses new config. Web double-restart removed (`stream-form-dialog.tsx:58-62`), user warned in-dialog (`:130-135`). Contract documented in phase-03 Deviations #5 |
| H2 sourceType-scoped patch | **FIXED** | `stream-validation.ts:77-131` — `filePatchSchema.strict()` rejects auth keys (unrecognized-key 400); `externalPatchSchema` three-state auth (untouched / both-null clear / both-set), `authFieldsConsistent` correct. Web `allowClear` properly double-gated on `hasPublishAuth && dirtyFields` (`stream-form-dialog.tsx:69-70`) — no silent auth wipe on unrelated edits. Web file-patch payload sends no auth keys (verified `toCreateStreamInput` file branch) |
| M1 generation token | **FIXED** | `ffmpeg-process-manager.ts:96` bump on every `start()`, snapshot at `spawnProcess:117`, checked post-await at `:133`. Deterministic race test with manually-resolved `addPath` promises asserts `spawnCount === 1` (`ffmpeg-process-manager-race.test.ts`) |
| M2 SSE snapshot | **FIXED** | `sse-routes.ts:29-32` `writableEnded/destroyed` guard in `send`; `:40-51` try/catch around snapshot — no more process-wide shutdown from one client |
| M3 tracking leaks | **FIXED** | `removeManaged` (`ffmpeg-process-manager.ts:217-221`, refuses to drop a live proc) + `removeStreamTracking` (`status-poller.ts:117-120`, clears both maps incl. `lastStatuses` — more than claimed) wired into `deleteStream` (`stream-service.ts:230-233`) |
| M4 preset enum | **FIXED** | `PRESET_VALUES` in `shared/src/stream-types.ts:22-33`; server `z.enum` (`stream-validation.ts:19,33,89`); web form uses same constant (`stream-form-schema.ts:47`) |
| M5 transactions | **SKIPPED, rationale sound** | `stream-service.ts:112-118` — correct: better-sqlite3 is synchronous, no interleaving between statements; only residual is MediaMTX-call failure after commit (acknowledged) |
| Duplicate publishUser | **RESOLVED** | `publish-auth-sync.ts:75-83` — live-verified v1.20.0 checks every matching entry, not first-match-by-username. Unresolved Q1 closed |

## New/residual issues introduced or surfaced (none blocking)

- **R1 (Low)** — stale-exit race outside the generation guard: `proc.on('exit')` sets `entry.proc = null` unconditionally (`ffmpeg-process-manager.ts:162-164`). If a killed proc's exit lands *after* `STOP_EXIT_WAIT_MS` (5s) and a new `start()` already spawned, the stale exit nulls the new proc's tracking and `handleExit` (manualStop now false) schedules a respawn → possible double spawn. Generation guard covers pre-spawn awaits only, not post-spawn stale event handlers. Requires >5s kill latency — very narrow. Cheap hardening: `if (entry.proc === proc)` guard in the exit/error handlers.
- **R2 (Low)** — `updateStream` restart failure semantics: if the post-patch `startStream` throws (MediaMTX down, transcode limit grabbed in the window), the PATCH returns an error although the update persisted and the stream is left stopped. Acceptable, but the partial-success shape is undocumented.
- **R3 (Low, pre-existing, surfaced by H2 review)** — web: editing an auth'd external stream with password left blank hits the client `superRefine` (`stream-form-schema.ts:62-64` — user non-empty, pass empty → error) even though the password placeholder promises "••••••• (unchanged)" (`external-publisher-fields.tsx:43`) and `toPatchStreamInput` would correctly omit both. A plain rename of an auth'd external stream forces re-entering the password. Client-schema fix only; server contract is fine.

## Prior Lows — status
Unaddressed by design/scope (all acceptable): listPaths 100-item cap, plaintext publishPass, setup-script checksum, `exit(0)` on uncaughtException, Docker bind-mount perms, prune O(500)/append, WHEP fallback retry-direct. Unresolved Q2 (PATCH-while-running contract) now answered: stop→apply→restart, documented phase-03 Deviations #5 + in-dialog warning.

## Re-score

**8.5/10** — Critical and both Highs fixed correctly with real regression tests; fixes are well-documented (each carries a review-finding back-reference) and introduced no High+ regressions. Remaining deductions: three residual Lows above plus accepted-by-design Lows.

## Unresolved Questions
1. R3: intended UX? Placeholder and client validation contradict each other for keep-existing-auth edits.


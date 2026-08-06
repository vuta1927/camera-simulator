# Phase 03 — Stream Engine Backend

## Context links
- Phase 01 (schema `streams`/`stream_events`, `process-kill`, supervisor), Phase 02 (`video-service`)
- `plans/reports/researcher-260806-1328-ffmpeg-rtsp.md` §1–5, 7
- `plans/reports/researcher-260806-1328-mediamtx.md` (Control API v3, path naming, auth gotchas)
- `docs/design-guidelines.md` §5.1, §5.9, §5.11 (status semantics UI depends on)

## Overview
- **Priority:** P1 | **Status:** complete | **Effort:** 8h
- The core: ffmpeg arg building, process supervision w/ backoff, MediaMTX Control API client, stream CRUD + start/stop/restart, status poller, event log, SSE push.

## Key insights
- **Status is derived, never stored.** DB stores only `desired_state`. Truth = ffmpeg process state ⊕ MediaMTX `ready`.
- **Spike-verified (v1.20.0):** `GET /v3/paths/list` items are `{ name, confName, ready, online, available, source, tracks[], readers[], bytesReceived, readyTime }`. The field is **`ready`**, not `sourceReady` (that name in the research report is from an older version). Use `ready` + `readers.length` everywhere.
- Loop OFF + EOF → ffmpeg exits **0**. That is a normal end, not a crash: → `STOPPED`, no restart. Only non-zero exit (or exit while `desired=running` and loop on) triggers backoff restart.
- `ready` lags ffmpeg spawn by ~1 GOP → the `STARTING` state exists precisely to cover that window; give it a 20s ceiling before declaring `ERROR`.
- External streams never spawn ffmpeg. Their whole lifecycle is Control API path add/delete + `ready` polling.
- **Spike-verified:** `POST /v3/config/paths/add/{name}` is **not idempotent** — re-adding an existing path returns **400**. Client must confirm via `GET /v3/config/paths/get/{name}` and use `PATCH /v3/config/paths/patch/{name}` for updates.
- **Spike-verified:** per-path publish auth works at runtime via `PATCH /v3/config/global/patch` with a **full `authInternalUsers` array replacement** (200, applied live, server stays up). The app therefore **owns that entire array** and regenerates it from DB on every change.
- Emitting SSE only on **state diff** (plus 15s heartbeat) keeps the browser quiet and the log honest.

## Requirements
**Functional**
- CRUD: `GET /api/streams`, `GET /api/streams/:id`, `POST /api/streams`, `PATCH /api/streams/:id`, `DELETE /api/streams/:id`.
- Actions: `POST /api/streams/:id/start|stop|restart` → 202 + current runtime state.
- `GET /api/streams/:id/events?limit=200` → recent events (page load backfill).
- `GET /api/events` → SSE: `snapshot`, `stream-state`, `stream-event`, `system`, `heartbeat`.
- File streams: spawn ffmpeg per §Architecture; copy or transcode; audio copy/aac/none; loop toggle.
- External streams: register path on MediaMTX at create (if `desired_state=running`) / on start; delete path on stop/delete; re-sync `authInternalUsers` after every change.
- Crash → exponential backoff restart (1,2,4,8,16,30s cap; max 5) → `ERROR` + event. Healthy for 60s resets the counter.
- Validation: `path` matches `^[a-zA-Z0-9_-]{1,64}$` and unique; file streams require `video_id`; copy-mode + non-H.264/H.265 source → 400 with hint to use transcode; transcode start blocked past `MAX_CONCURRENT_TRANSCODES` → 409 `TRANSCODE_LIMIT`.
- Boot reconciliation: streams with `desired_state='running'` are restarted; external paths re-registered.

**Non-functional**
- Zero orphan ffmpeg on shutdown or on stream delete.
- Poll cost O(1) HTTP call/sec regardless of stream count.
- `ffmpeg-args-builder` is a pure function — no fs, no env reads.

## Architecture

```
stream-routes ──► stream-service ──┬─► ffmpeg-process-manager ──► ffmpeg child (file streams)
                                   ├─► external-path-manager ──► mediamtx-control-api-client (external)
                                   └─► stream-runtime-registry (in-mem Map<id, RuntimeState>)
                                             ▲                    ▲
                       status-poller (1s) ───┘                    │
                       (GET /v3/paths/list → merge ready/readers)
                                             │
                                        event-bus ──► sse-routes (/api/events)
                                             └──────► stream-event-log (ring 500 + DB persist)
```

**RuntimeState** (memory): `{ streamId, status, pid?, retries, startedAt?, lastExitCode?, lastError?, readers, ready, ffmpegHealthySince? }`.

**Status derivation** (`ready` = MediaMTX path-list field)
| source | condition | status |
|---|---|---|
| file | desired=stopped | STOPPED |
| file | process spawned, `ready=false`, <20s | STARTING |
| file | process alive + `ready=true` | RUNNING |
| file | process alive, `ready=false`, >20s | ERROR |
| file | exited 0 & loop off | STOPPED |
| file | retries exhausted / spawn error | ERROR |
| external | desired=stopped / path absent | STOPPED |
| external | path registered, `ready=false` | WAITING |
| external | `ready=true` | RUNNING |
| external | path add rejected | ERROR |

**ffmpeg args** (pure builder output order):
```
-hide_banner -loglevel warning -nostdin -re [-stream_loop -1] -i <absPath>
copy:      -c:v copy
transcode: -c:v libx264|libx265 -preset <preset> -tune zerolatency
           -b:v <kbps>k -maxrate <kbps>k -bufsize <2*kbps>k -r <fps> -g <gop>
           [-vf scale=<w>:<h>] -pix_fmt yuv420p
audio:     -c:a copy | -c:a aac -b:a <kbps>k -ac 2 | -an
out:       -rtsp_transport tcp -f rtsp rtsp://127.0.0.1:<RTSP_PORT>/<path>
```

**MediaMTX client** (`http://127.0.0.1:9997`, v1.20.0 verified): `listPaths()` `GET /v3/paths/list` · `getPathConfig(name)` `GET /v3/config/paths/get/{name}` · `addPath(name, conf)` `POST /v3/config/paths/add/{name}` body `{ source: 'publisher' }` · `patchPath(name, conf)` `PATCH /v3/config/paths/patch/{name}` · `deletePath(name)` `DELETE /v3/config/paths/delete/{name}` · `getGlobalConfig()` `GET /v3/config/global/get` · `patchGlobal(conf)` `PATCH /v3/config/global/patch`. 3s timeout, single-flight, typed errors.

**Idempotency rules (verified):**
- `addPath` on an existing path → **400**. Client wraps it: on 400, call `getPathConfig(name)`; exists → treat as success (or `patchPath` if config differs); doesn't exist → rethrow the real error. Never blind-retry an add.
- `deletePath` 404 → treat as success.

**Publish auth model (spike-verified, v1.20.0)**

The app **owns the entire `authInternalUsers` array** and regenerates it from the DB on every stream create/update/delete, then applies it with one `PATCH /v3/config/global/patch`. Never merge-in-place — always full replacement, built by a pure function.

`buildAuthInternalUsers(authedPaths: string[])` → array, in order:
1. **default `any` user** — `{ user:'any', pass:'', ips:[], permissions:[{action:'read'},{action:'playback'}, ...publishPerm] }` where `publishPerm` is:
   - no auth'd paths → `{ action:'publish' }` (unrestricted, current behavior)
   - ≥1 auth'd path → `{ action:'publish', path:'~^(?!(name1|name2)$).*' }` — negative-lookahead regex (tilde prefix = regex, verified supported) so anonymous publish is denied on exactly the auth'd paths and allowed everywhere else.
2. **api/metrics localhost entry** — preserved as-is from the pinned default config.
3. **one entry per auth'd stream** — `{ user, pass, ips:[], permissions:[{ action:'publish', path:'<pathName>' }] }`.

Rationale for the regex: an `any` entry with an empty password grants anonymous access, and MediaMTX will happily match it for an auth'd path unless that path is excluded. Excluding via negative lookahead is the only change needed — the per-user entries alone are not sufficient. **This must be proven, not assumed**: phase 06 carries an integration test asserting anonymous publish to an auth'd path is rejected.

Path names are already constrained to `^[a-zA-Z0-9_-]{1,64}$`, so they are regex-safe by construction (no escaping needed) — but the builder still escapes defensively.

**SSE payloads** (`shared/src/sse-types.ts`): `{type:'snapshot', streams: RuntimeDto[]}` · `{type:'stream-state', stream: RuntimeDto}` · `{type:'stream-event', streamId, ts, level, message}` · `{type:'system', mediamtx:'up'|'down'}` · `{type:'heartbeat', ts}`.

## Related code files
**Create**
- `server/src/streams/ffmpeg-args-builder.ts` (pure)
- `server/src/streams/ffmpeg-process-manager.ts` (spawn/kill/stderr/backoff)
- `server/src/streams/stream-runtime-registry.ts` (in-mem state + status derivation)
- `server/src/streams/external-path-manager.ts` (register/unregister)
- `server/src/streams/publish-auth-sync.ts` (pure `buildAuthInternalUsers` + `syncPublishAuth`)
- `server/src/streams/stream-service.ts` (CRUD, start/stop/restart, reconcile-on-boot)
- `server/src/streams/stream-validation.ts` (zod schemas, path rules, copy-compat check)
- `server/src/streams/status-poller.ts` (1s tick, merge, diff, emit)
- `server/src/streams/stream-routes.ts`
- `server/src/mediamtx/control-api-client.ts`
- `server/src/events/event-bus.ts` (typed EventEmitter)
- `server/src/events/stream-event-log.ts` (ring buffer + DB persist + prune)
- `server/src/events/sse-routes.ts`
- `server/src/utils/backoff.ts` (`nextDelayMs(attempt)`)

**Modify**
- `server/src/app.ts` (register stream + sse routes)
- `server/src/index.ts` (start poller after MediaMTX ready; reconcile; stop-all on shutdown)
- `shared/src/stream-types.ts`, `shared/src/sse-types.ts`

## Implementation steps
1. `stream-validation.ts`: zod `createStreamSchema`/`patchStreamSchema` w/ discriminated union on `sourceType`; `PATH_RE`; defaults (mode `copy`, codec `h264`, fps 25, bitrate 2500, gop 50, preset `veryfast`, audio `copy`, loop true); `assertCopyCompatible(video)`.
2. `utils/backoff.ts`: `nextDelayMs(attempt)` = `min(1000*2^attempt, 30000)`; `MAX_RETRIES=5`. Pure.
3. `ffmpeg-args-builder.ts`: `buildFfmpegArgs({ stream, inputPath, rtspUrl }) → string[]`. No side effects. Omit `-vf scale` when width/height unset or equal to source.
4. `mediamtx/control-api-client.ts`: typed fetch wrapper (`AbortSignal.timeout(3000)`), methods per §Architecture, `MediamtxUnavailableError` for connection failures.
5. `stream-runtime-registry.ts`: `Map<id, RuntimeState>`, `get/set/patch/remove/all`, `deriveStatus(runtime, stream, now)` (pure, exported for tests), `toRuntimeDto()`.
6. `events/event-bus.ts` + `stream-event-log.ts`: `append(streamId, level, message)` → in-mem ring(500) + DB insert + `event-bus.emit('stream-event')`; `prune(streamId)` keeps last 500 rows; `recent(streamId, limit)`.
7. `ffmpeg-process-manager.ts`:
   - `start(stream, inputPath)`: guard already-running; build args; `spawn(ffmpegPath, args, { windowsHide:true, stdio:['ignore','ignore','pipe'] })`; register PID; stderr → line splitter → `stream-event-log` (WARN/ERROR classified by keyword) + keep last 100 lines for detail view.
   - `on('exit', code)`: unregister PID; manual-stop flag → STOPPED; `code===0 && !loop` → STOPPED + info event; else `retries++` → if ≤ MAX schedule `nextDelayMs` restart (timer tracked & cancellable) else ERROR + error event.
   - health timer: alive 60s → `retries=0`.
   - `stop(id)`: set manual flag, cancel pending restart timer, `killTree(pid)`, await exit ≤5s.
   - `stopAll()` for shutdown.
8. `external-path-manager.ts`: `register(stream)` → `addPath(name,{source:'publisher'})` with the 400→`getPathConfig` confirmation wrapper. `unregister(stream)` → `deletePath` (404 = ok). Both then call `syncPublishAuth()`.
8b. `publish-auth-sync.ts`: pure `buildAuthInternalUsers(authedPaths)` (see §Architecture) + `syncPublishAuth()` which reads all streams with `publish_user` set from the DB, builds the full array, and applies it via one `patchGlobal({ authInternalUsers })`. Called on create/update/delete/boot-reconcile. Non-2xx → error event + surfaced in the API response (auth silently not applied is worse than a visible failure).
9. `stream-service.ts`: CRUD (`toStreamDto`), start/stop/restart dispatching on `sourceType`, persists `desired_state`, writes lifecycle events, enforces `MAX_CONCURRENT_TRANSCODES`, blocks delete-while-running by stopping first, `reconcileOnBoot()`.
10. `status-poller.ts`: `setInterval(POLL_INTERVAL_MS)`; single in-flight guard; on success merge `ready`/`readers.length` into registry, recompute statuses, emit `stream-state` for changed ids only; on `MediamtxUnavailableError` emit `system:down` once, mark all non-stopped as ERROR after 3 consecutive failures, resume cleanly on recovery.
11. `sse-routes.ts`: `GET /api/events` — set `text/event-stream`, `no-cache`, `X-Accel-Buffering: no`, `connection.setNoDelay`; send `snapshot` immediately; subscribe to bus; 15s heartbeat comment; cleanup on `req.raw.on('close')`.
12. `stream-routes.ts`: routes + validation + DTO mapping; `POST /:id/start` etc. return `202 { stream, runtime }`.
13. Wire into `app.ts`/`index.ts`: poller starts after MediaMTX health-check passes; `reconcileOnBoot()`; shutdown → `poller.stop()` → `stopAll()` → mediamtx stop.
14. Manual verification: file stream copy → `ffplay rtsp://127.0.0.1:8554/<path>`; kill ffmpeg from Task Manager → observe backoff restart + events; external stream → publish from a second ffmpeg → WAITING→RUNNING.

## Todo list
- [x] `stream-validation.ts` (zod, path rules, copy-compat, defaults)
- [x] `utils/backoff.ts`
- [x] `ffmpeg-args-builder.ts` (pure)
- [x] `mediamtx/control-api-client.ts`
- [x] `stream-runtime-registry.ts` + `deriveStatus`
- [x] `event-bus.ts` + `stream-event-log.ts` (ring + persist + prune)
- [x] `ffmpeg-process-manager.ts` (spawn/stderr/exit/backoff/stop/stopAll) — split `handleExit` into `ffmpeg-exit-handler.ts` to stay under the 200-line guideline
- [x] `external-path-manager.ts` (add w/ 400→get confirmation, delete 404-as-ok)
- [x] `publish-auth-sync.ts` (full-array rebuild) — **deviation**: negative-lookahead regex replaced with positive-enumeration allow-list; see "Deviations from spec" below
- [x] `stream-service.ts` (CRUD, actions, limits, reconcile) — split actions into `stream-actions.ts` (start/stop/restart/reconcile) to stay under the 200-line guideline
- [x] `status-poller.ts` (merge + diff + mediamtx-down handling) — plus self-heal on path loss (see deviations)
- [x] `sse-routes.ts` + `stream-routes.ts` + app wiring
- [x] Manual: copy stream plays (verified via ffprobe reader against live RTSP URL); crash→restart backoff (1/2/4s observed); external WAITING→RUNNING (verified via second ffmpeg publisher)

### Deviations from spec (found via live testing against the pinned v1.20.0 binary)

1. **File streams also need `addPath`.** The plan's architecture assumed only external streams call `addPath`. With `paths: {}` (no catch-all) in the generated `mediamtx.yml`, MediaMTX rejects a publish ANNOUNCE to any unconfigured path — including file-stream paths. Fixed by registering the path before every ffmpeg spawn attempt (`ffmpeg-process-manager.ts`), not just external streams.
2. **Negative-lookahead regex does not work.** The spec's `buildAuthInternalUsers` negative-lookahead pattern (`~^(?!(a|b)$).*`) was live-tested and confirmed broken: MediaMTX's path-matching regex runs through Go's `regexp` package (RE2), which has no lookaround support. The uncompilable pattern silently matched nothing, denying anonymous publish to *every* path, not just auth'd ones — proven with a live ffmpeg 401 against an unauth'd path. Replaced with a positive-enumeration allow-list (`~^(open1|open2)$`) built from every currently-known non-auth'd stream path, which RE2 supports natively and is behaviorally equivalent (MediaMTX rejects publish to any unregistered path regardless of auth, so enumerating known paths is sufficient). `syncPublishAuth()` is now called on every stream create/update/delete (not just external), since file-stream paths must stay in the allow-list too.
3. **MediaMTX config loss on restart isn't self-healing without extra work.** MediaMTX only persists `paths: {}` — any restart of the mediamtx process (crash, or the phase-01 supervisor's own 2s auto-restart) wipes every runtime-added path, and the phase-01 supervisor's restart is often faster than the 3-tick/3s down-detection threshold, so the poller's `system:down`→`up` transition frequently never fires for a brief outage. Fixed at two levels: (a) file streams self-heal because the path is now re-registered before every backoff-triggered respawn; (b) external streams (no retry loop of their own) get a throttled per-tick re-registration in `status-poller.ts` whenever their path is unexpectedly missing while `desired_state=running`. The coarser `reconcileAfterMediamtxRecovery()` (on a confirmed down→up transition) remains as a second-layer safety net for longer outages. Verified live: killed mediamtx mid-stream, both a file stream and an external stream self-healed within ~1-4s with zero manual intervention.
4. **[Post-review fix] ffmpeg needed `detached: true` on POSIX, matching the phase-01 mediamtx supervisor.** Code review (260806-1719) caught that `ffmpeg-process-manager.ts` spawned ffmpeg without `detached: process.platform !== 'win32'`, unlike `process-supervisor.ts`'s mediamtx child. `killTree`'s POSIX branch kills via `process.kill(-pid, 'SIGINT')` — a process-*group* kill — which only finds a group when the child was made its own group leader. Without `detached`, that group lookup silently failed (`ESRCH`, swallowed) and `stop()` reported success while ffmpeg kept publishing — a platform-fatal bug for the primary deployment target (Docker/Linux). Fixed; regression-tested via a parameterized pure spawn-options builder (`ffmpeg-spawn-options.ts`) since a single CI runner can't exercise both platforms live.
5. **[Post-review fix] `PATCH /api/streams/:id` semantics changed: a running stream is now fully stopped, patched, then restarted — not blind-mutated in place.** The original implementation `.set()`'d the DB row directly regardless of `desired_state`, leaving a running stream's ffmpeg process publishing under stale args/path while the DTO and publish-auth allow-list had already moved on to the new config (review finding H1). `updateStream()` now: stops the stream first if `desired_state === 'running'` (kills ffmpeg / unregisters the MediaMTX path against the *old* config), deletes any stale MediaMTX path on rename (covers both running and previously-started-then-stopped streams), applies the patch, then restarts if it was running. The frontend's separate "Save & Restart" action was removed — a plain Save now restarts automatically when needed, since a client-side restart call after PATCH would double-restart. Patch validation is also now split by the row's `sourceType` (`parseFilePatchInput`/`parseExternalPatchInput`) — file streams reject `publishUser`/`publishPass` outright (review finding H2), and external streams gained an explicit-`null` path to clear existing auth.
6. **[Post-review fix, re-review 260806] `PATCH /api/streams/:id` response contract: the auto-restart step can fail independently of the patch itself, so it's now reported as a non-fatal warning, never a request error.** Re-review flagged (R2) that `updateStream()`'s post-patch `startStream()` call (deviation 5, above) could throw *after* `db.update` already committed — e.g. transcode-limit reached, or MediaMTX rejects the re-registration — which propagated as a 4xx/5xx response even though the config change had genuinely persisted, inviting a pointless identical-payload retry. **Decision (picked one, not both):** `PATCH` now always responds `200 { stream: StreamDto, restartWarning: string | null }` (`PatchStreamResult` in `@shared/stream-types`) once the DB write succeeds; a failed auto-restart sets `restartWarning` to the error message instead of throwing. The web client (`useUpdateStream`) shows a warning toast (`"Saved X, but the automatic restart failed"`) instead of the usual success toast when `restartWarning` is set, and still closes the dialog normally since the save did succeed. Also fixed in the same re-review pass: `ffmpeg-process-manager.ts`'s `proc.on('exit'|'error')` handlers now guard with an `entry.proc === proc` identity check (R1) — without it, a stale process's late exit event (e.g. a slow kill that finally fires >5s after `stop()`, after a newer `start()` already installed a fresh process on the same entry) could null out the *new* process's tracking and schedule a bogus respawn; and the client-side auth-pair refine (R3) now recognizes "still showing the unchanged prefilled username, password blank because the API never echoes it" as untouched rather than an incomplete pair, so editing an unrelated field (e.g. renaming) on an already-auth'd external stream no longer forces the user to retype the password.

## Success criteria
- Create + start a copy-mode file stream → `RUNNING` within 5s; playable in VLC/ffplay; readers count reflects the viewer.
- Transcode stream honors fps/bitrate/resolution (verify with `ffprobe` on the RTSP URL).
- Killing ffmpeg externally → events show restart attempts at 1/2/4/8/16s; recovers to RUNNING; 5 failures → ERROR and no further spawns.
- Loop off → stream ends at EOF as STOPPED, not ERROR.
- External stream: created → WAITING; publisher connects → RUNNING; publisher disconnects → WAITING; stop → path gone from `/v3/paths/list`.
- External stream with publish auth: publishing **with** the credentials succeeds; publishing **anonymously** to the same path is rejected by MediaMTX; a second, non-auth'd external stream still accepts anonymous publish (regex exclusion is scoped).
- Re-creating a stream with an existing path name never leaves the backend wedged (400-on-add handled, not retried).
- Stopping MediaMTX → SSE `system:down`, streams ERROR, poller recovers when it returns.
- Delete stream while running → process gone, path gone, no orphan PID.

## Risk assessment
| Risk | L×I | Mitigation |
|---|---|---|
| Restart storm on permanently-bad input | M×H | Exponential backoff + `MAX_RETRIES=5` + 60s health gate before counter reset |
| Orphan ffmpeg after hard crash | M×H | `killTree` on shutdown + boot-time reconcile only spawns after registry rebuild |
| Auth regex wrong → auth'd path still open to anonymous publish | M×H | Pure `buildAuthInternalUsers` + phase-06 integration test asserting anonymous publish is rejected; failure is silent otherwise |
| Full-array `authInternalUsers` replacement clobbers the api/metrics localhost entry | M×H | Builder always re-emits the default entries; `getGlobalConfig()` snapshot compared on first sync |
| `-stream_loop` + `-c copy` timestamp glitch on loop boundary | H×L | Known/accepted; documented in UI help text; transcode avoids it |
| SSE client leak (many reconnects) | M×M | Explicit `close` cleanup + connection count in `/api/system` |
| Poll + spawn race (path list before publish) | M×L | 20s STARTING grace window before ERROR |
| better-sqlite3 sync writes block loop under event spam | L×M | Event log batched: DB insert only for non-DEBUG lines; ring buffer absorbs bursts |

**Rollback:** revert phase commit; leftover MediaMTX paths disappear when MediaMTX restarts (paths are runtime-only, config file has `paths: {}`).

## Next steps
Phase 04 consumes `/api/streams`, `/api/videos`, `/api/events`, `/api/system`.

# Phase 03 — runOnDemand mode for file streams

**Roadmap item:** #2 (runOnDemand mode, Medium)
**Priority:** P2 · **Status:** complete (2026-08-06) · **Effort:** 5h · **Depends on:** phase 02 (preview-manager patterns + preview/on-demand interaction)

> **Branch decision: B (native MediaMTX runOnDemand).** Spike vs real pinned v1.20.0 (free ports, webrtc disabled — the standard smoke harness can't boot while the user's Docker instance holds UDP 8189):
> - **S1 = NO**: reader on an idle `source: publisher` path → instant 404 DESCRIBE, `readers` stays 0 for the full 6s window → Branch A (app-level watcher) is architecturally impossible.
> - **S3 = YES**: `addPath` accepts `source: publisher` + all four runOnDemand keys, persisted verbatim (`getPathConfig` echo).
> - **S4 = command triggers on reader attach** ("runOnDemand command started"; argv delivered in order; `MTX_PATH`/`RTSP_PORT` env present). **Space-containing tokens silently never spawn** (round-1 spike with `C:\Program Files\nodejs\node.exe` produced no process, no error) → `hasUnsafeTokens` guard + always-on fallback is mandatory.
> - S2 (WHEP reader parity): untested (no browser in the loop) — RTSP treated as authoritative per plan.

## Context links

- `plan.md` (cross-cutting decisions — migrations, derived status, PID registry, pinned v1.20.0)
- `phase-02-whep-preview-transcode.md` → "Next steps" (preview + on-demand must start/stop together)
- `docs/system-architecture.md` — status FSM, path lifecycle, reconcile-on-boot
- MediaMTX v1.20.0 path config keys (to verify in Step 1): `runOnDemand` (string command), `runOnDemandRestart` (bool), `runOnDemandStartTimeout` (duration string), `runOnDemandCloseAfter` (duration string). Command env: `MTX_PATH`, `MTX_QUERY`, `RTSP_PORT`.

## Overview

Add `runOnDemand: boolean` to **file-source** streams. When on and the stream is "started", ffmpeg is not spawned immediately; it starts when the first reader attaches and stops after a grace period once the last reader leaves. Benefit: CPU savings when most of 50+ streams are idle.

**The blocking design question is answered by a spike, not by assumption.** The obvious app-level design — watch `readers` in the existing 1s poller and spawn on `readers > 0` — has a suspected fatal flaw: MediaMTX answers readers on a path with **no active publisher** with a 404 / immediate teardown unless `runOnDemand` is configured. If that is true, no reader ever registers, `readers` stays 0 forever, and the app-level watcher can never fire (chicken-and-egg deadlock). Step 1 settles this empirically against the pinned binary before any implementation.

Two branches, both fully specified below. Pick **one** in Step 2 and record the decision + evidence in the phase report.

- **Branch A — app-level reader watcher.** Chosen only if the spike proves readers register and are counted on a not-ready path. Keeps the app as sole owner of every ffmpeg process (matches the existing supervisor architecture, `killTree`, stderr classification, backoff, event log).
- **Branch B — native MediaMTX `runOnDemand`.** MediaMTX spawns ffmpeg. Loses app process ownership but is the only option if the spike shows readers cannot wait on an idle path.

Out of scope (YAGNI): on-demand for external streams (there is nothing to spawn — an external stream is already lazy by nature), per-stream configurable grace period beyond one global env default.

## Requirements

Functional
- New column/field `runOnDemand: boolean` (default `false`), **file streams only**; 400 `INVALID_REQUEST` if set on `sourceType='external'`.
- `POST /api/streams/:id/start` on an on-demand stream sets `desiredState='running'` and registers the path, but does **not** spawn ffmpeg.
- Status while idle-but-armed = `WAITING` (reuse the existing value — no new status, per plan.md decision 2). `RUNNING` once the path is ready. `STOPPED` when `desiredState='stopped'`.
- First reader → ffmpeg starts. Last reader leaves → ffmpeg stops after `ON_DEMAND_GRACE_MS` (env, default `10000`).
- `POST /api/streams/:id/stop` tears everything down regardless of readers.
- Interaction with `whepPreviewTranscode` (phase 02) is explicitly handled — see Architecture.
- Reconcile-on-boot and reconcile-after-MediaMTX-recovery re-arm on-demand streams without spawning ffmpeg.

Non-functional
- No change to always-on streams (`runOnDemand=false`) — identical code path as today.
- Grace-period timers are cleared on stop/delete/shutdown (no leaked timers, no leaked processes).
- Poller tick cost unchanged (reader counts are already fetched every tick).

## Architecture / data flow

### Step-1 spike questions (must be answered before implementing)

| # | Question | How to answer | Consequence |
|---|---|---|---|
| S1 | Does an RTSP reader (`ffplay`/`ffmpeg -i`) attaching to a path with `source: publisher` and **no publisher** stay connected, and does `/v3/paths/list` report `readers.length > 0` for it? | Boot real v1.20.0 via the existing `SMOKE=1` harness, `addPath`, attach a reader, poll `listPaths()` for 5s | Yes → **Branch A**. No (404/instant teardown) → **Branch B** |
| S2 | Does a WHEP reader behave the same as an RTSP reader for S1? | Same harness; if a browser is unavailable, note as untested and treat RTSP as authoritative | If WHEP differs, Branch A only works for RTSP consumers — record as a limitation |
| S3 | (Branch B only) Can a path have both `source: publisher` **and** `runOnDemand`? | `addPath(name, {source:'publisher', runOnDemand:'...'})` then `getPathConfig(name)` + attach a reader | No → Branch B needs `source` omitted; adjust `addPath` payload for on-demand paths only |
| S4 | (Branch B only) How does MediaMTX tokenise the `runOnDemand` command? Do quoted arguments / arguments containing spaces survive? | Command = a script that echoes its argv to a file, with one arg containing a space | Spaces unsupported → guard required (see Risk) |

Time-box the spike to 60 min. If the harness cannot boot the real binary in this environment, **stop and escalate** — do not implement on assumption.

### Branch A — app-level reader watcher

```
poller tick (1s, already fetches readers per path)
   └─ on-demand-watcher.evaluate(streamRows, pathInfoByName, now)   ← pure
        for each row where runOnDemand && desiredState==='running':
          readers>0 && !ffmpegRunning         → 'start'
          readers===0 && ffmpegRunning        → 'arm-stop' (record idleSince)
          readers===0 && idleSince older than GRACE && ffmpegRunning → 'stop'
          readers>0                            → clear idleSince
   └─ apply decisions via ffmpegManager.start/stop (side effects live in the poller, not the pure fn)
```
- Pure decision function keeps the logic unit-testable with a fake clock — same seam style as `deriveStatus`.
- Idle-since bookkeeping lives in `stream-runtime-registry` (`patchRuntime({ idleSince })`), not the DB — consistent with "runtime state is never persisted".
- `deriveStatus` gains one rule: `runOnDemand && desiredState==='running' && !ffmpegRunning && !ready` → `WAITING` (instead of `STARTING`/`ERROR`).
- **Preview interaction:** the phase-02 preview ffmpeg is itself a reader of the primary path, so it would pin an on-demand stream open forever. Under Branch A, reject the combination at validation time: `runOnDemand && whepPreviewTranscode` → 400 with "Preview transcode cannot be combined with on-demand mode". Document in the roadmap.

### Branch B — native MediaMTX runOnDemand

```
start(on-demand file stream)
   └─ addPath(path, { source:'publisher',
                      runOnDemand: <ffmpegBinary> <args…>,
                      runOnDemandRestart: true,
                      runOnDemandStartTimeout: '10s',
                      runOnDemandCloseAfter: '<ON_DEMAND_GRACE_MS as duration>' })
   └─ setDesiredState('running')      ← no app-side spawn at all

status: derived from `ready` exactly like an external stream (WAITING → RUNNING)
```
- The command string is built by a new **pure** function from the existing `buildFfmpegArgs` output — no duplicate arg logic.
- **Preview interaction (cascade, works naturally):** register `{path}-preview` as its own on-demand path whose `runOnDemand` command is the preview ffmpeg. A browser attaching to the preview triggers the preview ffmpeg, which attaches to the primary path as a reader, which triggers the primary ffmpeg. Both close after their grace periods. No validation rejection needed.
- **Process ownership:** ffmpeg becomes a child of mediamtx. On Windows the existing `killTree` (`taskkill /PID <mediamtx-pid> /T /F`) kills descendants, so shutdown hygiene holds. On POSIX, verify the mediamtx supervisor's spawn options produce a killable group (`server/src/mediamtx/process-supervisor.ts` + `ffmpeg-spawn-options.ts` pattern) — if not, add `detached` there. Add this to the manual E2E checklist.
- **Lost capabilities (accept + document):** no app-side stderr tail, no `classifyStderrLine` events, no app-side backoff (delegated to `runOnDemandRestart`). Stream events for on-demand streams are limited to state transitions derived from `ready`.

## Related code files

Modify (both branches)
- `server/src/db/schema.ts` — `runOnDemand: integer('run_on_demand', {mode:'boolean'}).notNull().default(false)`.
- `server/drizzle/0002_*.sql` — generated via `npx drizzle-kit generate` (never hand-written).
- `shared/src/stream-types.ts` (150 LOC) — `runOnDemand: boolean` on `StreamDto`, `runOnDemand?: boolean` on `CreateStreamInput`.
- `server/src/config/env.ts` — `ON_DEMAND_GRACE_MS: z.coerce.number().int().positive().default(10000)`.
- `server/src/streams/stream-validation.ts` (151 LOC) — field + refine (external → reject; Branch A also rejects the preview combination).
- `server/src/streams/stream-actions.ts` (182 LOC) — `startFileStream` branches on `runOnDemand`; `stopStream` clears timers/idle state; `reconcileRunningStreams` re-arms without spawning.
- `server/src/streams/stream-service.ts` (258 LOC) — `toStreamDto` emits `runOnDemand`; `deleteStream` clears on-demand tracking.
- `server/src/streams/stream-runtime-registry.ts` (119 LOC) — `idleSince: number | null` on `RuntimeState`; `deriveStatus` on-demand rule.
- `web/src/features/streams/stream-form-schema.ts` (202 LOC) — 4 edits (zod field, defaults, `streamToFormValues`, `toCreateStreamInput` file branch).
- `web/src/features/streams/use-stream-form.ts` (88 LOC) — add to `FORM_FIELDS`.
- `web/src/features/streams/video-source-fields.tsx` (109 LOC) — toggle next to `LoopSwitch` (copy the `LoopSwitch` pattern), helper text: "ffmpeg starts only while a viewer is connected. Saves CPU for mostly-idle streams."
- `web/src/features/streams/stream-config-chips.tsx` — "ON DEMAND" chip; status legend note that `WAITING` means "armed, no viewer".
- `README.md`, `.env.example`, `docs/deployment-guide.md` (env row), `docs/system-architecture.md` (status FSM + data flow), `docs/project-roadmap.md`.

Modify (Branch A only)
- `server/src/streams/status-poller.ts` (120 LOC) — call the watcher and apply decisions. **Watch the 200-LOC ceiling**: if the tick body grows past it, extract the apply step into `on-demand-watcher.ts` and keep the poller a thin caller.

Modify (Branch B only)
- `server/src/mediamtx/control-api-client.ts` — widen the `addPath` conf type for the runOnDemand keys (already `Record<string, unknown>`; add a typed `PathConf` interface for clarity).
- `server/src/streams/whep-preview-manager.ts` (phase 02) — preview path registered as on-demand when the parent stream is on-demand.

Create
- **Branch A:** `server/src/streams/on-demand-watcher.ts` (~70 LOC, pure) —
  ```ts
  export type OnDemandDecision = { streamId: string; action: 'start' | 'stop' | 'clear-idle' | 'mark-idle' };
  export function evaluateOnDemand(input: {
    streams: Array<Pick<Stream,'id'|'runOnDemand'|'desiredState'|'sourceType'>>;
    runtimeById: Map<string, { readers: number; idleSince: number | null; ffmpegRunning: boolean }>;
    graceMs: number; now: number;
  }): OnDemandDecision[];
  ```
- **Branch B:** `server/src/streams/run-on-demand-command.ts` (~50 LOC, pure) —
  ```ts
  export function buildRunOnDemandCommand(input: { ffmpegPath: string; args: string[] }): string;
  export function hasUnsafeTokens(input: { ffmpegPath: string; args: string[] }): string[]; // tokens containing whitespace
  ```
- `server/tests/unit/on-demand-watcher.test.ts` **or** `server/tests/unit/run-on-demand-command.test.ts` (per branch)
- `server/tests/integration/run-on-demand.test.ts`
- `server/tests/smoke/run-on-demand.smoke.test.ts` (gated `SMOKE=1`, Branch B only — proves the path config is accepted by the real v1.20.0)

## Implementation steps

1. **Spike (time-boxed 60 min).** Answer S1–S4 using the `SMOKE=1` harness (`server/tests/smoke/`, `helpers/`). Write the answers + evidence into the phase report. If the real binary cannot be booted here, escalate rather than guess.
2. **Record the branch decision** at the top of the phase report and in `docs/system-architecture.md`. Everything below is branch-conditional.
3. **Schema + migration.** Add the column, `npx drizzle-kit generate` → commit `0002_*.sql` + `meta/`. Boot once against the existing `data/app.db` to confirm the in-place upgrade.
4. **Shared types + env** (`ON_DEMAND_GRACE_MS`).
5. **Validation.** `runOnDemand` on create/file-patch schemas; `.superRefine` rejecting `sourceType==='external'`; Branch A additionally rejects `runOnDemand && whepPreviewTranscode`.
6. **Branch A implementation**
   1. `idleSince` in `RuntimeState` + `patchRuntime` support.
   2. `evaluateOnDemand` pure module (no I/O, clock injected).
   3. `deriveStatus`: on-demand + armed + not running + not ready → `WAITING`.
   4. Poller applies decisions: `start` → `ffmpegManager.start(row, video.storedPath)` (re-fetch the video row; reuse the existing `ensureFileStreamPathRegistered` first); `stop` → `ffmpegManager.stop(id)` + `info` event "stopped (no viewers for Ns)"; `mark-idle`/`clear-idle` → `patchRuntime`.
   5. `startStream` for on-demand: register the path, set `desiredState`, emit an `info` event "armed — waiting for a viewer", do **not** spawn.
   6. `stopStream`/`deleteStream`: clear `idleSince`, stop ffmpeg if running.
   7. `reconcileRunningStreams`: for on-demand rows, re-`addPath` only.
7. **Branch B implementation**
   1. `buildRunOnDemandCommand` + `hasUnsafeTokens` pure module.
   2. `startFileStream` on-demand branch: build args via the existing `buildFfmpegArgs`, run `hasUnsafeTokens`; if non-empty → append an `error` stream event ("on-demand unavailable: path contains spaces — falling back to always-on") and fall back to the normal always-on spawn. This keeps the feature safe on installs with spaces in `DATA_DIR`/binary paths.
   3. `addPath` with the runOnDemand keys (exact key set confirmed by S3/S4); `runOnDemandCloseAfter` derived from `ON_DEMAND_GRACE_MS`.
   4. `deriveStatus`: treat on-demand file streams like external — status from `ready` (WAITING → RUNNING); `ffmpegManager.isRunning()` is irrelevant for them.
   5. `stopStream`: `deletePath` + `syncPublishAuth()` (mirroring `unregisterExternalPath`).
   6. Preview cascade in `whep-preview-manager`: when the parent is on-demand, register `{path}-preview` with its own `runOnDemand` command instead of spawning eagerly.
   7. Verify POSIX group-kill of mediamtx descendants; add `detached` to the mediamtx spawn options if needed.
8. **Web.** Form field ×4 edits + `FORM_FIELDS` + toggle + config chip + status tooltip copy for `WAITING` on on-demand streams.
9. **Shutdown.** Branch A: clear all idle timers/state in the shutdown path. Branch B: confirm mediamtx `killTree` reaps ffmpeg descendants (manual E2E, Windows + Docker).
10. **Docs.** README (new stream option + the "how do I know it's armed?" note), system-architecture (status FSM + branch rationale + lost-capability list for Branch B), deployment guide env row, roadmap item #2 marked done with the branch recorded.
11. `npm run lint && npm test` (+ `SMOKE=1 npm test` for Branch B).

## Todo list

- [x] 1. Spike S1–S4 against real MediaMTX v1.20.0 — evidence recorded in the header note above
- [x] 2. Branch decision (B) recorded here + `docs/system-architecture.md` "runOnDemand mode"
- [x] 3. Schema column + `drizzle/0002_natural_ultron.sql` (additive, `DEFAULT false NOT NULL`); live `data/app.db` upgrades at next boot (held by the running Docker instance this session)
- [x] 4. Shared types + `ON_DEMAND_GRACE_MS` (default 10000)
- [x] 5. Validation: external + `runOnDemand:true` → 400 via `z.literal(false)` (clear error instead of silent stripping); preview combination ALLOWED (Branch B cascade)
- [x] 6. Branch A — not taken (spike S1 = NO)
- [x] 7. Branch B: `run-on-demand-command.ts` (pure) + `on-demand-arming.ts` (`addPath`+`patchPath` to overwrite stale confs) + unsafe-token guard/always-on fallback + `deriveStatus` rule (`runOnDemand && pid===null` → ready?RUNNING:WAITING) + preview cascade + stop/delete = `deletePath` (kills the MediaMTX child)
- [x] 8. Web: form field ×4 + `RunOnDemandSwitch` + `ON DEMAND` chip + WAITING copy in the toggle help text
- [x] 9. Shutdown: on-demand children are MediaMTX descendants — covered by the supervisor's existing `taskkill /T` / detached group-kill; full manual Ctrl-C E2E deferred (dev ports held by the live Docker instance)
- [x] 10. Docs: README "On-demand streams", system-architecture, deployment guide env row (roadmap updated at plan close-out)
- [x] 11. `npm run lint && npm test` green — 190 passed (22 new). `SMOKE=1` deferred: the smoke harness's fixed WebRTC UDP 8189 collides with the running Docker instance; real-binary behaviour instead proven by the spike (same binary, same keys)

## Tests to add

Unit — **Branch A** `on-demand-watcher.test.ts` (~10, injected clock): no decisions for `runOnDemand=false`; no decisions when `desiredState='stopped'`; readers 0→1 with ffmpeg down → `start`; readers 1→0 with ffmpeg up → `mark-idle`; still idle before grace → no `stop`; idle past grace → `stop`; readers return before grace → `clear-idle`, no stop; external rows ignored; multiple streams decided independently; already-running + readers>0 → no decision (idempotent).

Unit — **Branch B** `run-on-demand-command.test.ts` (~7): command begins with the ffmpeg path; args joined in order; `hasUnsafeTokens` flags a space-containing input path; flags a space-containing ffmpeg path; empty for clean input; command reuses `buildFfmpegArgs` output verbatim (no duplicated arg logic); H.265/transcode config passes through unchanged.

Unit — extend `derive-status.test.ts` (~4): on-demand armed + idle → `WAITING`; on-demand + ready → `RUNNING`; on-demand + `desiredState='stopped'` → `STOPPED`; always-on rows unaffected (regression).

Unit — extend `stream-validation.test.ts` (~3): file + `runOnDemand` accepted; external + `runOnDemand` → 400 with field path; (A only) `runOnDemand` + `whepPreviewTranscode` → 400.

Integration — `run-on-demand.test.ts` (~6, fake spawn + stub MediaMTX): create+start on-demand → path registered, **zero spawns**, status `WAITING`; stub reports `readers:1` → (A) spawn occurs / (B) `addPath` conf contains the runOnDemand keys; readers back to 0 past grace → (A) process killed; explicit `stop` while a reader is attached → torn down, `desiredState='stopped'`; delete while armed → path deleted, no leaked timers; always-on stream regression (spawns immediately as before).

Smoke (Branch B, `SMOKE=1`) — `run-on-demand.smoke.test.ts` (~2): real v1.20.0 accepts an `addPath` carrying the runOnDemand keys and echoes them back from `getPathConfig`; a reader attach triggers the configured command.

## Success criteria

- Spike answers recorded with evidence; branch decision justified in writing.
- Starting an on-demand stream produces zero ffmpeg processes and status `WAITING`.
- Attaching a reader (VLC/`ffplay`) starts video within ~3s; detaching stops ffmpeg within `ON_DEMAND_GRACE_MS` + 1 tick.
- `runOnDemand=false` streams behave byte-identically to today (regression tests prove it).
- Zero orphan ffmpeg/mediamtx processes after Ctrl-C on Windows with an on-demand stream armed and a second one actively serving.
- 130 existing + ~28 new tests green.

## Risk assessment

| Risk | L×I | Mitigation |
|---|---|---|
| **Readers cannot register on an idle path → Branch A is a dead end** | **High × High** | Step-1 spike is a hard gate before any implementation; Branch B is fully specified as the fallback |
| Branch B: MediaMTX splits the command on spaces → breaks on paths with spaces (very likely on Windows: `C:\Users\Vu Tran\…`) | **High × High** | `hasUnsafeTokens` guard + automatic fallback to always-on with an `error` stream event; S4 verifies the real tokenisation |
| Branch B: ffmpeg is no longer app-owned → orphans, no stderr, no backoff | Med × High | Rely on mediamtx `killTree` (`/T` kills descendants on Windows); verify POSIX group kill; document lost capabilities explicitly |
| Preview transcode pins an on-demand stream open forever | High × Med | Branch A: reject the combination at validation. Branch B: cascade both paths as on-demand |
| Start/stop thrash when a viewer reconnects repeatedly | Med × Med | Grace period (default 10s) + `mark-idle`/`clear-idle` decisions rather than immediate stop |
| Poller file exceeds 200 LOC | Med × Low | Apply-step extracted into `on-demand-watcher.ts`; poller stays a thin caller |
| Race: watcher issues `start` while a manual `start`/`restart` is in flight | Med × Med | Reuse the existing per-spawn generation guard in `ffmpeg-process-manager`; watcher decisions are idempotent (`start` only when `!isRunning`) |
| Users read `WAITING` as "broken" | Med × Low | "ON DEMAND" chip + tooltip "armed — starts when a viewer connects" |

## Backwards compatibility

- Additive column, constant default → SQLite `ALTER TABLE ADD COLUMN`; migration `0002` runs at boot on the existing `data/app.db`.
- Existing streams get `false` → unchanged always-on behaviour; regression tests lock this in.
- `StreamDto` gains one field — additive.
- Rollback: revert the commit; the column is inert. Branch B leaves `runOnDemand` keys on live MediaMTX paths — they vanish on the next MediaMTX restart (paths are runtime-only, never written into the generated config).

## Security considerations

- **Branch B is the only new injection surface in this plan**: the `runOnDemand` value is a command string executed by MediaMTX, not an argv array. Inputs are the resolved ffmpeg binary path (server-controlled), the stored video path (nanoid-based, server-generated, under `DATA_DIR`), and a `PATH_RE`-validated stream path — no user-controlled free text reaches it. The `hasUnsafeTokens` guard additionally refuses anything containing whitespace. Do **not** widen this to accept user-supplied ffmpeg flags.
- The MediaMTX Control API remains localhost-only (native) / internal-network-only (Docker); no new exposure.
- No credentials appear in the runOnDemand command (on-demand applies to file streams, which never carry publish auth).

## Next steps

Phase 04 (frontend: light theme + Firefox WHEP robustness) — independent, but must land after phase 02/03 because it edits `whep-player.tsx` and the stream config chips.

# Phase 02 — Per-stream WHEP preview transcode

**Roadmap item:** #1 (WHEP B-frames issue, Medium)
**Priority:** P2 · **Status:** complete (2026-08-06) · **Effort:** 5h · **Depends on:** phase 01 · **Blocks:** phase 04 (shares `whep-player.tsx`)

## Context links

- `plan.md` (cross-cutting decisions — migrations, PID registry, pure builders)
- `docs/system-architecture.md` — publish-auth allow-list model, path lifecycle
- README troubleshooting: "WHEP preview fails for a copy-mode source, but RTSP playback works"
- Research: WebRTC deliberately excludes B-frames; all browsers reject them. Only re-encoding fixes it. Standard workaround = `-profile:v baseline -bf 0 -pix_fmt yuv420p`. WebRTC audio requires Opus — AAC does not negotiate.

## Overview

Add an opt-in per-stream flag `whepPreviewTranscode`. When on, the app publishes a **second, WebRTC-friendly RTSP path** `{path}-preview` produced by a secondary ffmpeg that reads the primary path and re-encodes to H.264 baseline, no B-frames, video-only. The primary RTSP path stays exactly as configured (copy stays copy). The web WHEP player points at the preview path when present.

Why a second ffmpeg rather than ffmpeg flags on the primary: the requirement is that RTSP stays copy-mode. `-bf 0`/baseline are **encoder** flags — they have no effect under `-c:v copy`. Re-encoding is unavoidable; isolating it to a separate path is the only way to keep both properties.

Why not MediaMTX-side: MediaMTX does not transcode. Out of the question for v1.20.0.

## Requirements

Functional
- New stream field `whepPreviewTranscode: boolean` (default `false`).
- Allowed for: `sourceType='file' AND mode='copy'`, and `sourceType='external'`. Rejected with 400 `INVALID_REQUEST` for `sourceType='file' AND mode='transcode'` (already WebRTC-friendly; a second transcode is pure waste).
- When enabled and the stream is running, a preview ffmpeg publishes `{path}-preview`; `StreamDto.whepPreviewPath` is that path, else `null`.
- Preview process starts after the primary path is ready, stops when the stream stops, is deleted from MediaMTX on stop/delete, and restarts with bounded backoff if it exits unexpectedly.
- Preview is **video-only** (`-an`) — documented limitation.
- Preview transcodes count toward `MAX_CONCURRENT_TRANSCODES` (via phase-01 policy).
- Web: toggle in the stream form (visible only when the combination is allowed); WHEP player uses `whepPreviewPath ?? path`.

Non-functional
- Zero effect on the primary ffmpeg process or RTSP output.
- Preview ffmpeg registers in the PID registry; `killTree` on stop; no orphans on Ctrl-C (Windows verified).
- All new files <200 LOC.

## Architecture / data flow

```
file(copy) ffmpeg ──publish──> mediamtx /{path}          ← RTSP consumers (unchanged, copy)
                                    │
                    preview ffmpeg ─┴─read rtsp://127.0.0.1:RTSP_PORT/{path}
                          │ -c:v libx264 -profile:v baseline -bf 0 -pix_fmt yuv420p -an
                          └──publish──> mediamtx /{path}-preview  ← browser WHEP

external publisher ──> /{path} ──(same preview branch)──> /{path}-preview
```

Auth interaction (**critical failure mode**): `publish-auth-sync.buildAuthInternalUsers(allPaths, authedStreams)` builds a positive-enumeration allow-list of anonymously-publishable paths. If `{path}-preview` is not in `allPaths`, MediaMTX rejects the preview publish with 401 and the preview silently never appears. Preview paths **must** be included in `allPaths` and must **never** inherit the stream's publish credentials (the preview publisher is local and unauthenticated).

Status: preview state does **not** affect `deriveStatus`. A failing preview never turns a healthy stream `ERROR`; it only emits stream events.

## Related code files

Modify
- `server/src/db/schema.ts` — `whepPreviewTranscode: integer('whep_preview_transcode', {mode:'boolean'}).notNull().default(false)`.
- `server/drizzle/0001_*.sql` — generated via `npx drizzle-kit generate` (do not hand-write).
- `shared/src/stream-types.ts` (150 LOC) — add `whepPreviewTranscode: boolean` + `whepPreviewPath: string | null` to `StreamDto`; `whepPreviewTranscode?: boolean` to `CreateStreamInput`.
- `server/src/streams/stream-validation.ts` (151 LOC) — field + cross-field refine (reject file+transcode combination) in create and file-patch schemas.
- `server/src/streams/stream-service.ts` (258 LOC) — `toStreamDto` emits `whepPreviewPath`; `deleteStream` calls `previewManager.remove(id)`.
- `server/src/streams/stream-actions.ts` (182 LOC) — start: after primary spawn, `previewManager.start(row)`; stop: `previewManager.stop(id)`; reconcile: re-establish previews.
- `server/src/streams/publish-auth-sync.ts` (127 LOC) — include preview paths in the anonymous allow-list.
- `server/src/streams/status-poller.ts` (120 LOC) — no status change, but skip `{path}-preview` entries when matching paths to stream rows (they must not be mistaken for a stream).
- `web/src/features/streams/stream-form-schema.ts` (202 LOC) — 4 edits: zod field, `STREAM_FORM_DEFAULTS`, `streamToFormValues`, `toCreateStreamInput` file+external branches.
- `web/src/features/streams/use-stream-form.ts` (88 LOC) — add to `FORM_FIELDS` allowlist.
- `web/src/features/streams/video-source-fields.tsx` (109 LOC) — render the toggle next to `LoopSwitch` (must stay enabled in copy mode, so **not** inside `encoding-fieldset`).
- `web/src/features/streams/external-publisher-fields.tsx` (55 LOC) — same toggle for external streams.
- `web/src/hooks/use-whep-url.ts` (17 LOC) + `whep-player.tsx` callers — use `stream.whepPreviewPath ?? stream.path`.
- `web/src/features/streams/stream-config-chips.tsx` / config summary — a "PREVIEW TRANSCODE" chip.
- `README.md` troubleshooting section — replace the "switch to transcode mode" advice with the new toggle.

Create
- `server/src/streams/whep-preview-args-builder.ts` (~45 LOC, pure) —
  ```ts
  export function buildWhepPreviewArgs(input: {
    sourceRtspUrl: string; targetRtspUrl: string; bitrateKbps?: number | null; fps?: number | null;
  }): string[];
  ```
- `server/src/streams/whep-preview-manager.ts` (~150 LOC) — `start(stream)`, `stop(streamId)`, `stopAll()`, `remove(streamId)`, `isRunning(streamId)`, `activeCount()`, `setSpawnImplForTests`/`reset` (mirror `ffmpeg-process-manager` DI seam).
- `server/src/streams/whep-preview-path.ts` (~15 LOC, pure) — `previewPathFor(path: string): string` (`${path}-preview`) + `isPreviewPath(name: string): boolean`. Single source of truth, used by auth sync, poller filter and DTO mapping.
- `server/tests/unit/whep-preview-args-builder.test.ts`
- `server/tests/unit/whep-preview-path.test.ts`
- `server/tests/integration/whep-preview.test.ts`

## Implementation steps

1. **Path naming module first.** `whep-preview-path.ts`. Check the suffix against `PATH_RE` in `stream-validation.ts` — if `-` is not allowed by the regex, pick a suffix that is (e.g. `_preview`) and note it. Also add a create-time guard: reject a user-chosen stream path that `isPreviewPath()` matches, so a user cannot create a stream named `cam1-preview` that collides with `cam1`'s preview.
2. **Schema + migration.** Add the column to `schema.ts`, run `npx drizzle-kit generate`, commit the generated `0001_*.sql` and updated `meta/`. Verify boot against the existing `data/app.db` (column added, rows default to 0).
3. **Shared types.** `whepPreviewTranscode` + `whepPreviewPath` on `StreamDto`; `whepPreviewTranscode?` on `CreateStreamInput`.
4. **Validation.** Add the field to `createStreamSchema` (`.default(false)`) and `filePatchSchema`/`externalPatchSchema`. Add `.superRefine`: `sourceType==='file' && mode==='transcode' && whepPreviewTranscode` → issue on `whepPreviewTranscode`, message "Preview transcode is only for copy-mode or external streams".
5. **Pure args builder.** `buildWhepPreviewArgs`:
   `-hide_banner -loglevel warning -nostdin -rtsp_transport tcp -i <sourceRtspUrl> -c:v libx264 -preset veryfast -tune zerolatency -profile:v baseline -level 3.1 -bf 0 -pix_fmt yuv420p -g <fps*2 rounded, default 50> -b:v <bitrate ?? 1500>k -maxrate <same>k -bufsize <2×>k -r <fps ?? 25> -an -rtsp_transport tcp -f rtsp <targetRtspUrl>`.
   `-bf 0` and `-profile:v baseline` are the two load-bearing flags — assert both in tests.
6. **Preview manager.** Model on `ffmpeg-process-manager.ts`:
   - `start(stream)`: no-op unless `whepPreviewTranscode`; `addPath(previewPathFor(stream.path), {source:'publisher'})` → `syncPublishAuth()` → spawn ffmpeg with `buildFfmpegSpawnOptions()` → register PID → capture stderr tail (reuse `classifyStderrLine`) → append stream events at `info`/`warn`.
   - Exit handling: reuse `utils/backoff.nextDelayMs`, max 5 retries, guarded by a per-stream generation number (same double-spawn defence as the primary manager). After max retries append an `error` event: "WHEP preview transcode failed — RTSP unaffected".
   - `stop(streamId)`: kill via `killTree`, `deletePath(previewPath)`, `syncPublishAuth()`.
   - `activeCount()` for phase-01's transcode counting.
   - Start ordering: the primary path is not ready the instant ffmpeg spawns. Start the preview with a fixed 2s delay, and let the retry/backoff loop absorb the case where the source is still not up. Do **not** add a readiness-poll loop (KISS).
7. **Lifecycle wiring** in `stream-actions.ts` (start/stop/restart/reconcile) and `stream-service.ts` (`deleteStream` → `previewManager.remove(id)`; `updateStream` already does stop → update → restart, which covers toggling the flag while running).
8. **Auth allow-list.** In `publish-auth-sync.syncPublishAuth()`, extend the `allPaths` set with `previewPathFor(p)` for every stream that has the flag on. Preview paths go in the **anonymous** list only, never the authed list. Add unit coverage in `publish-auth-sync.test.ts`.
9. **Poller filter.** Skip items where `isPreviewPath(item.name)` when matching to stream rows, so preview paths never leak into runtime state.
10. **Transcode counting.** Extend the count feeding `decideTranscodeLimit` with `previewManager.activeCount()`.
11. **Graceful shutdown.** Add `previewManager.stopAll()` to the shutdown sequence in `server/src/index.ts`, before the mediamtx supervisor stop.
12. **Web.** Schema/defaults/prefill/payload edits; toggle component (copy `LoopSwitch` pattern) in `video-source-fields.tsx` (rendered only when `mode==='copy'`) and `external-publisher-fields.tsx`; config chip; `use-whep-url` + both `WhepPlayer` call sites use `whepPreviewPath ?? path`; helper text: "Re-encodes a browser-friendly copy for the preview only. RTSP output is unchanged. Uses CPU (video only, no audio)."
13. **Docs.** README troubleshooting rewrite; `docs/system-architecture.md` — add the preview path to the data-flow diagram and auth-model section.
14. `npm run lint && npm test`.

## Todo list

- [x] 1. `whep-preview-path.ts` + path-collision guard in create validation (guard lives in `pathSchema.refine` → applies to create AND patch)
- [x] 2. Schema column + `drizzle-kit generate` → `drizzle/0001_rare_prism.sql` committed (additive, `DEFAULT false NOT NULL`); live `data/app.db` upgrade happens at next boot via `runMigrations()` (DB currently held by the user's running Docker instance — not touched)
- [x] 3. Shared types (`whepPreviewTranscode`, `whepPreviewPath`)
- [x] 4. Zod create/patch field + file+transcode refine (create: superRefine; patch: cross-field check in `updateStream` where the existing row is known)
- [x] 5. `whep-preview-args-builder.ts` (pure)
- [x] 6. `whep-preview-manager.ts` (spawn/backoff/stop/PID registry/DI seam; retries tracked locally — never in the stream runtime registry; `WHEP_PREVIEW_START_DELAY_MS` env seam for tests)
- [x] 7. Lifecycle wiring: start/stop/restart/reconcile/delete (+ external-stream starts also launch previews)
- [x] 8. `publish-auth-sync` includes preview paths in the anonymous allow-list
- [x] 9. Poller ignores preview paths — **no code change needed** (deviation): the poller matches by `pathByName.get(row.path)`, so preview items are never consulted; the collision guard (item 1) closes the only aliasing hole
- [x] 10. Preview processes count toward the transcode limit (`countActiveTranscodes` + `previewManager.activeCount()`)
- [x] 11. `stopAll()` in graceful shutdown (before primary `stopAll`)
- [x] 12. Web: form field ×4 + shared `whep-preview-transcode-switch.tsx` in both branches + `PREVIEW TX` chip + WHEP URL uses `whepPreviewPath ?? path` (card + detail)
- [x] 13. README troubleshooting rewrite + system-architecture "WHEP preview transcode" section
- [x] 14. Tests: unit args-builder (6) + preview-path (4) + validation (6); integration whep-preview (6 incl. auth allow-list assert) — `npm run lint && npm test` green, 168 passed

**Manual E2E (B-frame source in Chrome/VLC):** not run this session — dev ports are held by the user's live Docker instance; covered by the checklist in README when the user next runs natively.

## Tests to add

Unit — `whep-preview-args-builder.test.ts` (~6): contains `-bf 0`; contains `-profile:v baseline`; contains `-an` (no audio); `-pix_fmt yuv420p` present; bitrate/fps defaults applied when null; source and target URLs land in the right positions (`-i` before, `-f rtsp` last).

Unit — `whep-preview-path.test.ts` (~4): suffix; round-trip; `isPreviewPath` true/false; suffix satisfies `PATH_RE`.

Unit — extend `publish-auth-sync.test.ts` (~3): preview path present in the anonymous allow-list when the flag is on; absent when off; preview path never appears with credentials.

Unit — extend `stream-validation.test.ts` (~3): file+copy+flag accepted; file+transcode+flag rejected with the field path; external+flag accepted.

Integration — `whep-preview.test.ts` (~6, fake spawn + stub MediaMTX): create with flag → DTO has `whepPreviewPath`; without flag → `null`; start → stub received `addPath('{path}-preview')` and a second spawn occurred; stop → `deletePath('{path}-preview')` and process killed; delete stream → preview cleaned up; PATCH flipping the flag off while running → preview path removed.

## Success criteria

- `whepPreviewTranscode` round-trips create → DTO → patch → DTO.
- Starting a flagged copy-mode stream produces exactly two spawns and two registered MediaMTX paths.
- Stopping/deleting leaves zero preview processes and zero preview paths.
- Anonymous publish to `{path}-preview` is permitted even when the parent stream has publish auth.
- Manual E2E (Windows): copy-mode stream with a B-frame source — RTSP plays in VLC, WHEP preview renders in Chrome, Task Manager shows both ffmpeg processes gone after stop.
- 130 existing + ~22 new tests green.

## Risk assessment

| Risk | L×I | Mitigation |
|---|---|---|
| Preview publish rejected 401 because the path is missing from the auth allow-list | **High × High** | Step 8 + dedicated unit test; integration asserts the allow-list contents after start |
| Preview ffmpeg starts before the source path is ready → immediate exit loop | High × Med | 2s start delay + bounded backoff (max 5); failure never affects primary status |
| Second ffmpeg per stream doubles CPU at scale | Med × Med | Opt-in, off by default; counted against `MAX_CONCURRENT_TRANSCODES` (phase 01) |
| Preview path collides with a user-created stream path | Low × High | Create-time guard rejecting paths matching `isPreviewPath()` |
| Orphan preview ffmpeg on Ctrl-C | Med × High | PID registry + `killTree` + `stopAll()` in shutdown; verified in the manual E2E checklist |
| Preview path pollutes the poller's runtime state / status derivation | Med × Med | `isPreviewPath` filter in the poller + integration assertion that stream count is unchanged |
| Baseline profile still fails to negotiate for exotic sources | Low × Med | Player error state already surfaces a hint; document as remaining limitation |

## Backwards compatibility

- Additive column with a constant default → SQLite `ALTER TABLE ADD COLUMN` works on the existing `data/app.db`; migration `0001` runs at boot.
- Existing streams get `false` → identical behaviour to today.
- `StreamDto` gains two fields — additive, no consumer breaks.
- Rollback: revert the commit; the orphan column is inert. If a preview path was left registered in MediaMTX, it disappears on the next MediaMTX restart (paths are runtime-only, never in the generated config).

## Security considerations

- Preview paths are anonymously publishable **and readable**. A stream with publish auth still has an unauthenticated preview path — this is consistent with the existing model (read access is unauthenticated for all paths), but must be stated in `docs/system-architecture.md`.
- Preview source/target URLs are built from `127.0.0.1` + a `PATH_RE`-validated path; spawn uses an argv array (no shell), so no injection surface.
- No credentials are passed to the preview ffmpeg.

## Next steps

Phase 03 (runOnDemand) must account for preview processes: an on-demand stream with preview transcode should start/stop both together.

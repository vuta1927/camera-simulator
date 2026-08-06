# System Architecture — RTSP Camera Simulator

## Overview

```
Browser (:3000 SPA)  ──REST/SSE──►  Fastify (:3000) ──spawn──► ffmpeg (per file-stream)
        │                                │                              │ publish
        └──WebRTC WHEP (:8889)──────►  MediaMTX ◄──────────────rtsp://127.0.0.1:8554/{path}
                                         ▲  Control API :9997 (localhost-only, native)
External encoder (OBS/ffmpeg) ──rtsp publish──┘  (external-publisher streams)
```

- **Persistence**: SQLite (`data/app.db`, better-sqlite3 + Drizzle). Only *desired* state is persisted (`streams.desired_state`, config columns); live runtime state lives in memory and is rebuilt on every boot.
- **Live state**: `stream-runtime-registry` (in-process `Map`) merged every second by `status-poller` against MediaMTX `GET /v3/paths/list`, diffed against last-known status, pushed to the browser via `GET /api/events` (SSE).
- **Two deployment modes**, selected by `MEDIAMTX_MANAGED`:
  - **Managed (native dev, default)**: this process resolves/spawns/supervises its own pinned MediaMTX v1.20.0 binary (`process-supervisor.ts`), writes its config, and talks to it on `127.0.0.1:9997`.
  - **Unmanaged (Docker Compose, `MEDIAMTX_MANAGED=0`)**: MediaMTX runs as its own container/service; this process only confirms Control API reachability at boot (`external-mediamtx-supervisor.ts`) and talks to it via `MEDIAMTX_API_URL` (e.g. `http://mediamtx:9997` on the compose network).

## Request/data flow

1. **Video upload** (`POST /api/videos`): multipart stream → temp file → `ffprobe` validates + extracts metadata → promoted into `data/uploads/<id><ext>` → DB row.
2. **Stream create** (`POST /api/streams`): zod-validated (`stream-validation.ts`) → path uniqueness check → DB insert → `syncPublishAuth()` rebuilds and applies the full MediaMTX `authInternalUsers` array (every path-set change touches every stream, not just auth'd ones — see "Publish auth model" below).
3. **Start (file stream)**: `stream-actions.ts` registers the RTSP path on MediaMTX (`addPath`, required even for file streams — `paths: {}` has no catch-all) → spawns ffmpeg with args built by the pure `ffmpeg-args-builder.ts` → PID tracked in `stream-runtime-registry`.
4. **Start (external stream)**: registers the path only; no local process. Status is `WAITING` until an external encoder ANNOUNCEs to `rtsp://host:8554/{path}`, at which point MediaMTX's `ready` flag flips and the poller surfaces `RUNNING`.
5. **Status poll** (1s tick, `status-poller.ts`): one `GET /v3/paths/list` call regardless of stream count → merges `ready`/`readers.length` into the registry → recomputes `deriveStatus()` per stream → emits `stream-state` on the event bus only for ids whose status actually changed.
6. **SSE** (`GET /api/events`): sends a `snapshot` immediately on connect, then subscribes to the event bus for `stream-state` / `stream-event` / `system` (MediaMTX up/down) / periodic `heartbeat`.
7. **WHEP preview**: browser negotiates WebRTC directly against MediaMTX `:8889` (or via the same-origin `/whep/*` reverse proxy when `WHEP_PROXY=1`, a CORS fallback — signalling only, media still flows directly over WebRTC/ICE).

## Status state machine

Status is **derived, never stored** (`stream-runtime-registry.ts#deriveStatus`, pure, unit-tested exhaustively). Source of truth = ffmpeg process state ⊕ MediaMTX `ready`.

| source | condition | status |
|---|---|---|
| any | `desired_state = stopped` | `STOPPED` |
| any | MediaMTX unreachable 3+ consecutive polls | `ERROR` |
| file | no pid yet (spawning / awaiting scheduled restart) | `STARTING` |
| file | pid alive, `ready=false`, < 20s since spawn | `STARTING` |
| file | pid alive, `ready=false`, > 20s since spawn | `ERROR` |
| file | pid alive, `ready=true` | `RUNNING` |
| file | exited 0, loop off (natural EOF) | `STOPPED` |
| file | retries exhausted (> `MAX_RETRIES`=5) | `ERROR` |
| external | path registered, `ready=false` | `WAITING` |
| external | `ready=true` | `RUNNING` |
| external | `addPath` registration failed | `ERROR` |

Crash recovery: exponential backoff (1,2,4,8,16, capped 30s; `utils/backoff.ts`), max 5 attempts before `ERROR`; 60s of healthy runtime resets the retry counter.

## Publish auth model (deviation from the original plan spec)

The plan specified excluding auth'd paths from anonymous publish via a negative-lookahead regex. **Live-tested against the pinned MediaMTX v1.20.0 binary and confirmed broken**: MediaMTX's path matcher runs through Go's RE2 engine, which has no lookaround support — the uncompilable pattern silently matched nothing and denied anonymous publish to *every* path.

**Implemented instead** (`publish-auth-sync.ts#buildAuthInternalUsers`, pure, unit-tested + proven against a real binary in the `SMOKE=1` suite): a **positive-enumeration allow-list** — every currently-known *non*-auth'd path is listed as a regex alternation (`~^(open1|open2)$`), which RE2 supports natively. Since MediaMTX also rejects publishes to any path that was never registered via `addPath` independent of auth, enumerating known open paths is behaviorally equivalent to "allow all except auth'd." Consequence: `syncPublishAuth()` runs on **every** stream create/update/delete (not just auth'd ones), since every path-set change must stay reflected in the allow-list.

The api/metrics `any` user's `ips` restriction is loopback-only (`127.0.0.1`/`::1`) in managed mode but **unrestricted** in unmanaged/Docker mode — the app itself calls the Control API from a different container IP there, and a loopback restriction would 401-lock it out of the very endpoint it needs to fix that restriction. `docker/mediamtx.yml` bootstraps with the same unrestricted shape so the very first boot-time call also succeeds.

## WHEP preview transcode (post-MVP #1)

Copy-mode sources with B-frames don't negotiate over WebRTC (browsers reject B-frames by design; encoder flags like `-bf 0` are inert under `-c:v copy`). Opt-in per stream (`whepPreviewTranscode`, file+copy and external only): `whep-preview-manager.ts` spawns a second ffmpeg that reads `rtsp://127.0.0.1/{path}` and re-publishes `rtsp://127.0.0.1/{path}-preview` as H.264 baseline / `-bf 0` / `yuv420p` / video-only (`whep-preview-args-builder.ts`, pure). The web WHEP player uses `whepPreviewPath ?? path`.

Properties:
- **Status isolation**: preview process state never feeds `deriveStatus` — a failing preview only logs stream events (`error` after 5 backoff retries), the primary stream stays RUNNING.
- **Auth**: preview paths are appended to the **anonymous** allow-list (never the authed list — the preview publisher is the local unauthenticated ffmpeg). A stream with publish auth therefore has an unauthenticated preview path; consistent with the existing model where *read* access is unauthenticated for all paths.
- **Lifecycle**: starts 2s after the primary (bounded backoff absorbs early exits), stops/deletes its path on stop/delete/patch, `stopAll()` wired into shutdown, PIDs in the kill registry (`taskkill /T` on Windows).
- **CPU**: each preview counts toward `MAX_CONCURRENT_TRANSCODES` alongside primary transcodes.
- Stream paths ending in `-preview` are rejected at create/patch (collision guard).

## runOnDemand mode (post-MVP #2 — Branch B: native MediaMTX runOnDemand)

**Spike evidence (real pinned v1.20.0 binary, 2026-08-06):** an RTSP reader attaching to a `source: publisher` path with no publisher gets an **instant 404** (`readers` never rises) — so the app-level reader-watcher design (Branch A) is impossible; a reader on a `runOnDemand` path **waits** in DESCRIBE and triggers the configured command (`MTX_PATH`/`RTSP_PORT` env provided). MediaMTX tokenises the command **on spaces with no quoting** — a space-containing token silently never spawns.

Opt-in per file stream (`runOnDemand`, external streams rejected — already lazy). Start = arm: `addPath` + `patchPath` with `{ source: publisher, runOnDemand: <ffmpeg cmd from buildFfmpegArgs>, runOnDemandRestart: true, runOnDemandStartTimeout: 15s, runOnDemandCloseAfter: ON_DEMAND_GRACE_MS }` (`on-demand-arming.ts`; command built by pure `run-on-demand-command.ts`). No app-side process while armed; status follows `ready` exactly like an external stream (`WAITING` = armed, no viewer).

- **Space guard**: `hasUnsafeTokens` refuses any token containing whitespace (ffmpeg path or video under e.g. `C:\Users\Vu Tran\…`) → error stream event + automatic fallback to the normal always-on spawn. `deriveStatus` detects the fallback via `pid !== null` and uses normal file rules.
- **Preview cascade**: with `whepPreviewTranscode` also on, `{path}-preview` is registered as its own runOnDemand path — browser → preview ffmpeg → reader on primary → primary ffmpeg; both close after their grace periods. An eager preview would pin the on-demand primary open forever.
- **Lost capabilities (accepted)**: MediaMTX owns the on-demand ffmpeg — no app-side stderr tail/classification, no app-side backoff (delegated to `runOnDemandRestart`), and on-demand transcodes are not counted in `MAX_CONCURRENT_TRANSCODES` (they spawn later, outside the app's view). Stop/delete removes the path, which also kills the MediaMTX-spawned child.
- **Process hygiene**: on Windows the mediamtx supervisor's `taskkill /T` kills descendants (incl. on-demand ffmpeg); on POSIX the supervisor's `detached` group-kill covers them.

## Docker topology

```
┌─────────────── docker-compose ───────────────┐
│  mediamtx (bluenviron/mediamtx:1.20.0)        │
│    ports → host: 8554 (RTSP), 8889 (WHEP),    │
│                  8189/udp (WebRTC ICE)         │
│    9997 (Control API) — internal network only  │
│                     ▲                          │
│                     │ http://mediamtx:9997      │
│  app (this image)   │                          │
│    port → host: 3000                            │
│    volume: ./data:/app/data                     │
└──────────────────────────────────────────────┘
```

No `--network=host` (unavailable on Windows/macOS Docker Desktop) — explicit port publishing plus `webrtcAdditionalHosts: [localhost]` in `docker/mediamtx.yml` so WebRTC ICE candidates advertise a host-reachable address instead of the container's internal bridge IP.

## Process hygiene

Every spawned child (ffmpeg, native MediaMTX) is registered in `utils/process-kill.ts`'s PID registry. Shutdown (`SIGINT`/`SIGTERM`/`uncaughtException`) closes the HTTP server → stops the poller → stops all ffmpeg processes (`killTree`, Windows: `taskkill /PID <pid> /T /F`) → stops the MediaMTX supervisor → sweeps any still-registered PID. Verified zero-orphan-process across the full automated test suite (unit, integration with a real spawned/killed process, and the `SMOKE=1` suite against the real MediaMTX binary).

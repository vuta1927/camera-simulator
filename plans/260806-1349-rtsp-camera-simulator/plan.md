---
title: "RTSP Camera Simulator — MVP Implementation"
description: "Web app that simulates IP camera RTSP streams from uploaded videos or external publishers, via MediaMTX + ffmpeg, with a dark control-room dashboard."
status: complete
priority: P1
effort: 29h
branch: main
tags: [rtsp, mediamtx, ffmpeg, fastify, react, sqlite, greenfield]
created: 2026-08-06
---

# RTSP Camera Simulator — Implementation Plan

Greenfield. Monorepo (npm workspaces): `server/` Fastify TS + `web/` Vite React TS + `shared/` types (source-shared, no build step).
Stack is BINDING per `docs/tech-stack.md`; UI is BINDING per `docs/design-guidelines.md`.

## Phases

| # | Phase | Status | Effort | Blocked by |
|---|-------|--------|--------|-----------|
| 01 | [Scaffolding & Infrastructure](phase-01-scaffolding-and-infrastructure.md) | complete | 5h | — |
| 02 | [Video Library Backend](phase-02-video-library-backend.md) | complete | 3h | 01 |
| 03 | [Stream Engine Backend](phase-03-stream-engine-backend.md) | complete | 8h | 01, 02 |
| 04 | [Frontend Shell, Dashboard & Library](phase-04-frontend-shell-dashboard-library.md) | complete | 5h | 01, 02, 03 |
| 05 | [Stream Create/Detail & WHEP Preview](phase-05-stream-forms-detail-whep-preview.md) | complete | 5h | 04 |
| 06 | [Tests, Docker & Hardening](phase-06-tests-docker-and-hardening.md) | complete | 3h | 05 |

Sequential execution by a single agent. No parallel file ownership required.

## Architecture (one screen)

```
Browser (:3000 SPA)  ──REST/SSE──►  Fastify (:3000) ──spawn──► ffmpeg (per file-stream)
        │                                │                              │ publish
        └──WebRTC WHEP (:8889)──────►  MediaMTX (child process) ◄────rtsp://127.0.0.1:8554/{path}
                                         ▲  Control API :9997 (localhost)
External encoder (OBS/ffmpeg) ──rtsp publish──┘  (external-publisher streams)
```

- **Persistence**: SQLite `data/app.db` (better-sqlite3 + Drizzle). Only *desired* state persisted; live state in-memory.
- **Live state**: `stream-runtime-registry` (in-mem) + 1s poller over MediaMTX `/v3/paths/list` (`ready` field) → diffed → SSE `/api/events`.
- **Binaries**: `ffmpeg-static`/`ffprobe-static` npm; **MediaMTX pinned to v1.20.0** (spike-verified on Windows), downloaded by `scripts/setup-mediamtx.mjs` into `bin/`; Docker uses `bluenviron/mediamtx:1.20.0`. Env overrides `FFMPEG_PATH`, `FFPROBE_PATH`, `MEDIAMTX_PATH`.

## Cross-cutting decisions

1. Status is derived, never stored: `STOPPED | STARTING | RUNNING | WAITING | ERROR`. Source of truth = ffmpeg process state ⊕ MediaMTX `ready`.
2. `shared/` is consumed as TS source (tsconfig paths + vite alias) — no publish/build step (KISS).
3. Full DB schema lands in phase 01 → no mid-plan migrations.
4. All ffmpeg arg construction is one pure function → highest-value unit test surface.
5. Windows-first: RTSP TCP only, `taskkill /PID <pid> /T /F` for process trees, `windowsHide: true`.

## Global risks

| Risk | L×I | Mitigation |
|---|---|---|
| Publish-auth misconfig leaves an auth'd path open to anonymous publish | M×H | App owns the whole `authInternalUsers` array; `any` publish permission excludes auth'd paths via negative-lookahead regex; proven by a `SMOKE=1` test (phase 03/06) |
| MediaMTX config keys drift on a future version bump | L×H | v1.20.0 pinned + spike-verified everywhere (native + Docker); fail-fast on early mediamtx exit w/ stderr surfaced (phase 01) |
| WHEP blocked by CORS/ICE from :3000 → :8889 | M×M | Fastify reverse-proxy `/whep/*` → 8889 fallback (phase 05) |
| Orphan ffmpeg/mediamtx processes on crash | M×H | PID registry + shutdown hooks + `taskkill /T` (phase 01/03) |
| Transcode CPU exhaustion | M×M | Soft concurrent-transcode limit (default 4), UI warning (phase 03) |

## Definition of done (MVP)

`npm run setup && npm run dev` → upload video → create file stream (copy) → Start → dashboard shows RUNNING → RTSP URL plays in VLC/ffplay → WHEP preview renders → create external stream → shows WAITING → external ffmpeg publish → RUNNING. `npm test` green. Ctrl-C leaves zero orphan processes.

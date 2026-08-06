# Tech Stack — RTSP Camera Simulator

**Date:** 2026-08-06 | **Status:** Selected (auto mode, based on research reports in `plans/reports/researcher-260806-1328-*.md`)

## Product Summary

Web app simulating IP camera RTSP streams. Users upload video files, create/configure streams (codec, fps, bitrate, resolution, GOP, audio), start/stop them, monitor status, preview in browser. Also supports **external-publisher (relay) streams**: app registers an RTSP path on MediaMTX and an external party pushes video into it (no file, no local ffmpeg). Target: dev/testing tool for NVR/VMS/CV pipelines. Runs locally (Windows/Linux) or via Docker Compose.

## Stack Decisions

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Runtime | Node.js 24 + TypeScript | Available on dev machine; strong child-process + I/O APIs |
| Backend | Fastify | Fast, built-in streaming/multipart, lighter than NestJS (YAGNI) |
| Upload | @fastify/multipart (busboy-based) | Native Fastify multipart; streaming to disk, size limits |
| DB | SQLite + better-sqlite3 + Drizzle ORM | Zero external deps, transactional, local-first |
| Frontend | React 18 + Vite | Dashboard SPA; no SSR/SEO need → no Next.js |
| UI | Tailwind CSS + shadcn/ui | Composable dashboard components |
| RTSP server | MediaMTX (latest stable) | Control API v3 for runtime path add/remove; RTSP :8554, API :9997, WebRTC :8889 |
| Stream publisher | FFmpeg child processes (spawned by backend) | Full control of codec/fps/bitrate; direct status + stderr surfacing to UI |
| FFmpeg binaries | `ffmpeg-static` + `ffprobe-static` npm packages | ffmpeg NOT installed on host; zero-setup cross-platform. `FFMPEG_PATH`/`FFPROBE_PATH` env override |
| MediaMTX binary | Setup script downloads platform binary; Docker Compose alt | No native install needed; `MEDIAMTX_PATH` override |
| Browser preview | MediaMTX WebRTC WHEP (port 8889) | ~50–100ms latency, no plugins; HLS fallback later if needed |
| Live status | Server-Sent Events (SSE) | One-way push (stream states, errors); simpler than WebSocket |

## Key Technical Decisions

1. **Publish model (MVP):** Two source types per stream:
   - **Video file (simulated):** backend spawns/kills ffmpeg per stream on user Start/Stop ("always-on"). MediaMTX `runOnDemand` deferred as future enhancement.
   - **External publisher (relay):** backend registers path via MediaMTX Control API (`POST /v3/config/paths/add/{name}`); external encoder (ffmpeg/OBS/device) publishes to `rtsp://host:8554/{name}`. Status from `sourceReady` in `GET /v3/paths/list` → UI shows WAITING FOR PUBLISHER / RECEIVING. Optional per-path publish auth (MediaMTX auth config).
2. **FFmpeg command shape:** `-re -stream_loop -1 -i <file> [transcode opts] -rtsp_transport tcp -f rtsp rtsp://127.0.0.1:8554/<path>`.
3. **Copy vs transcode:** UI offers "copy" mode (source passthrough, ~3–4% CPU, 50+ streams) and "transcode" mode (libx264/libx265 + fps/bitrate/resolution/GOP, ~25–40% CPU per 1080p stream). Default: copy if source is H.264, warn on CPU cost for transcode.
4. **Codec support:** H.264 default (safe), H.265 optional (MediaMTX supported, less tested). AV1 excluded. Audio: AAC copy/transcode/drop.
5. **Transport:** TCP-only RTSP on Windows (UDP port mapping complex in Docker/Windows).
6. **Path naming:** alphanumeric + underscore/hyphen only (MediaMTX API constraint).
7. **Stream status:** ffmpeg process state + MediaMTX `GET /v3/paths/list` (`sourceReady`, reader count) polled by backend, pushed to UI via SSE.
8. **Process hygiene:** track PIDs, kill children on shutdown (Windows: `taskkill /PID /T /F`), exponential backoff restart on crash (max retries).
9. **Storage layout:** `data/uploads/` (videos), `data/app.db` (SQLite). Validate uploads with ffprobe (json), reject non-video.

## Ports

| Service | Port |
|---------|------|
| Web UI + API (Fastify serves built SPA + REST + SSE) | 3000 |
| MediaMTX RTSP | 8554 |
| MediaMTX Control API (localhost only) | 9997 |
| MediaMTX WebRTC/WHEP | 8889 |

## Competitive Gap (validation)

Existing tools (kerberos-io virtual-rtsp, camera-to-rtsp) are CLI/Docker-only, static config, no UI. No existing tool combines web UI + multi-stream management + per-stream encoding config. Idea validated.

## Unresolved Questions

1. Max concurrent transcode streams acceptable? (default soft limit 4, configurable)
2. Docker Compose priority vs native Windows run? (both provided; native first for dev)

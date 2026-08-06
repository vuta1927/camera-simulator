# Project Overview & PDR — RTSP Camera Simulator

**Status:** MVP Complete | **Last Updated:** 2026-08-06 | **Tests:** 130 green | **Code Review:** 8.5/10 (post-fixes)

---

## Product Summary

**RTSP Camera Simulator** is a web-based testing tool that simulates IP camera RTSP streams for developers and QA engineers validating NVR/VMS/CV systems. Users upload video files, create configurable streams (codec, fps, bitrate, resolution), start/stop playback, and monitor live status. Also supports external publishers (relay mode) where an external encoder publishes to a registered RTSP path. Built on MediaMTX (RTSP/WebRTC server) and FFmpeg (stream publishing). Runs native on Windows/Linux/macOS or via Docker Compose.

**Target users:** developers, QA engineers, systems integrators testing camera systems  
**Deployment:** Windows/macOS/Linux native or Docker Compose  
**Primary ports:** 3000 (web), 8554 (RTSP), 8889 (WebRTC/WHEP)

---

## User Stories

1. **Upload & manage video library**  
   As a dev, I want to upload MP4 files once and reuse them for multiple stream configurations.

2. **Create file-source streams**  
   As a tester, I want to create streams from my uploaded videos, configure encoding (copy/transcode, fps, bitrate, resolution), then start/stop them on demand.

3. **Preview in browser**  
   As a developer, I want to click a stream and see WHEP (WebRTC) playback in the browser dashboard with ~100ms latency.

4. **Play RTSP URLs in external players**  
   As a systems integrator, I want to point VLC/ffplay/NVR at the published RTSP URL and verify stream integrity outside the web UI.

5. **Relay external publishers**  
   As an OBS operator, I want to publish my camera feed to a registered RTSP path and have it relayed through the app with optional per-stream authentication.

6. **Monitor stream status in real-time**  
   As an operator, I want to see stream state (RUNNING/STOPPED/ERROR/WAITING) update live on the dashboard via Server-Sent Events.

7. **Per-stream publish authentication**  
   As a security admin, I want to optionally password-protect individual streams so only authorized publishers can push to them.

---

## Functional Requirements

### Video Library
- **Upload**: Accept .mp4/.mov/.mkv files; validate with ffprobe before accepting.
- **Metadata extraction**: Detect codec, fps, resolution, duration; display in library UI.
- **Reuse**: Each uploaded video can power multiple streams.
- **Deletion**: Reject delete if video is in use; support delete if not in-use.

### Stream Creation (file-source)
- **Source type**: select uploaded video by name.
- **Encoding modes**:
  - **Copy**: passthrough, no re-encode (~3–4% CPU, scales to 50+ streams).
  - **Transcode**: libx264/libx265 with configurable fps/bitrate/resolution/GOP (~25–40% CPU per 1080p).
- **Codec support**: H.264 (default), H.265 (optional).
- **Audio handling**: AAC copy/transcode/drop.
- **Loop**: repeat source on EOF or stop.

### Stream Creation (external-publisher)
- **Source type**: external (no local file).
- **Behavior**: register RTSP path on MediaMTX; wait for external encoder to publish.
- **Status**: show WAITING until publisher connects; RUNNING when live.
- **Publish auth (optional)**: require username/password credentials.

### Stream Control
- **Start**: spawn ffmpeg or register path; begin publishing.
- **Stop**: stop ffmpeg or await publisher disconnect.
- **Restart**: stop and immediately re-start.

### Status Monitoring
- **Real-time updates**: Server-Sent Events pushing stream state changes every 1s.
- **Stream state machine**: STOPPED → STARTING → RUNNING | ERROR | WAITING.
- **Live readers**: show external subscriber count.

### WHEP Preview
- **WebRTC playback**: negotiate session directly with MediaMTX `:8889`.
- **Fallback**: reverse proxy `/whep/*` when CORS/ICE blocked.
- **Multi-browser**: support 2+ concurrent connections per stream.

### External Publisher Integration
- **Copy-paste ready**: UI displays `ffmpeg -re -i in.mp4 -c copy -rtsp_transport tcp -f rtsp rtsp://host:8554/path` for external publish.
- **Auth support**: embed credentials in URL if stream protected.

---

## Non-Functional Requirements

### Platform & Deployment
- **Windows-first**: native spawn, SIGINT/SIGTERM graceful shutdown, `taskkill /PID /T /F` for process trees.
- **Docker alternative**: Compose with MediaMTX as separate service.
- **Cross-platform**: native binaries for ffmpeg/mediamtx resolved via npm packages + setup script.

### Ports (configurable via env)
| Port | Service | Default |
|------|---------|---------|
| 3000 | Web UI + REST API + SSE | 3000 |
| 8554 | RTSP media | 8554 |
| 8889 | WebRTC/WHEP | 8889 |
| 9997 | MediaMTX Control API (localhost/internal) | 9997 |

### Scalability & Resource Limits
- **Soft transcode limit**: default 4 concurrent transcodes (configurable; UI warns if exceeded).
- **Upload cap**: 2GB per file.
- **Concurrent streams**: ~50+ copy-mode, ~4–8 transcode (CPU-dependent).

### Database
- **SQLite** + Drizzle ORM; local `data/app.db`.
- **Desired state persisted**: stream config, video metadata, publish auth.
- **Runtime state in-memory**: reconstructed from ffmpeg PID tracking + MediaMTX `/v3/paths/list` poller.

### Security
- **Upload validation**: ffprobe integrity checks; no file-type spoofing.
- **Path validation**: strict regex `^[a-zA-Z0-9_-]{1,64}$`; no traversal surface.
- **Publish auth**: positive-enumeration allow-list; auth'd paths excluded from anonymous publish.
- **API secrets**: publish password write-only (never returned in DTOs).
- **Process isolation**: child processes (ffmpeg, mediamtx) tracked and killed on shutdown.

### Performance
- **Test suite**: `npm test` < 20s; 130 tests unit/integration/smoke.
- **Build time**: web ~1s (Vite), server ~8ms (esbuild).
- **WHEP latency**: ~50–100ms.
- **Status polling**: 1s tick; SSE heartbeat 15s.

### Observability
- **Logging**: structured logs with service prefixes; error details in API responses.
- **Stream event log**: per-stream ring buffer (500 events) + DB persistence.
- **Build artifacts**: source maps in dev mode.

---

## Scope Boundaries (MVP Constraints)

### Out of Scope (Post-MVP Backlog)

**Known limitations addressed in post-MVP:**
1. **WHEP B-frames**: some copy-mode sources (B-frames, certain profiles) don't negotiate cleanly over WebRTC; workaround: switch to transcode mode. (Future: per-stream WHEP encoding.)
2. **Firefox untested**: WHEP tested on Chrome/Edge; Firefox may have client-side WHEP issues. (Future: browser compatibility testing.)
3. **Light theme**: dark-only UI. (Future: theme toggle.)
4. **runOnDemand mode**: external streams start only when a client connects. (Future: lazy external path management.)
5. **Transcode CPU exhaustion**: no hard limits, only soft warnings. (Future: queue/queue-reject policies.)
6. **>100 streams**: MediaMTX `/paths/list` pagination default 100-item page. (Future: handle pagination or bump internal limit.)

**See also:** implementation plan `plans/260806-1349-rtsp-camera-simulator/plan.md` § "Global risks" and phase-06 Deviations.

---

## Acceptance Criteria (MVP Definition of Done)

- ✅ `npm run setup && npm run dev` → upload video → create file stream (copy mode) → **Start** → dashboard shows `RUNNING` within ~5s.
- ✅ RTSP URL plays in VLC or `ffplay rtsp://localhost:8554/<path>`.
- ✅ WHEP preview renders on dashboard and stream detail page; simultaneous 2-browser playback works.
- ✅ External publisher stream created → shows `WAITING` → external ffmpeg publish → shows `RUNNING` → stop publisher → back to `WAITING`.
- ✅ Publish auth: if configured, anonymous publish rejected; auth'd publish accepted; non-auth'd external stream still accepts anonymous.
- ✅ `docker compose up -d --build` brings up mediamtx + app; SPA on :3000; RTSP :8554 and WHEP :8889 work.
- ✅ `npm run build && npm start` serves SPA + API on single port; deep links (`/streams/:id`) don't 404.
- ✅ `npm test` green, zero skipped, <20s.
- ✅ `SMOKE=1 npm test` passes: anonymous publish to auth'd path rejected by real MediaMTX v1.20.0.
- ✅ Ctrl-C leaves zero orphan ffmpeg/mediamtx processes (verified on Windows via Task Manager).

---

## Architecture at a Glance

```
Browser (:3000 SPA)  ──REST/SSE──►  Fastify (:3000) ──spawn──► ffmpeg (per file-stream)
        │                                │                              │ publish
        └──WebRTC WHEP (:8889)──────►  MediaMTX ◄──────────────rtsp://127.0.0.1:8554/{path}
                                         ▲  Control API :9997
External encoder (OBS/ffmpeg) ──rtsp publish──┘  (external-publisher streams)
```

**Key components:**
- **Fastify** backend: REST API + SSE + multipart upload + static SPA serving.
- **MediaMTX**: RTSP/WebRTC server; controlled via HTTP v3 API.
- **FFmpeg**: spawned on demand per file-source stream; managed via PID tracking and graceful shutdown.
- **SQLite + Drizzle**: stream config, video metadata, publish auth.
- **React + Tailwind**: dark-mode control-room dashboard.

**Data flow:**
1. Video upload → ffprobe validation → persisted in `data/uploads/`.
2. Stream create → DB insert → `syncPublishAuth()` rebuilds MediaMTX allow-list.
3. Stream start (file) → spawn ffmpeg + register path on MediaMTX.
4. Status poll (1s): MediaMTX `/v3/paths/list` merged with ffmpeg PID state → SSE push to browser.
5. WHEP preview: browser WebRTC offer/answer with MediaMTX directly.

**Live state reconstruction:** on boot, ffmpeg processes are killed (not tracked across restarts); desired state re-applied from DB.

---

## Success Metrics

| Metric | Target | Achieved |
|--------|--------|----------|
| Test coverage | 100+ unit/integration tests | ✅ 130 green |
| Process safety | Zero orphan processes on Ctrl-C | ✅ Verified Windows |
| Code quality | No files >200 LOC, TS strict | ✅ 39 server + 63 web files, all pass |
| Security review | No injection, path traversal, auth bypass | ✅ Code review verified |
| Performance | <20s test suite, <1s web build | ✅ Achieved |

---

## Technical Decisions (see `docs/tech-stack.md` for details)

- **npm workspaces**: server/web/shared (source-shared, no build step).
- **Deployment modes**: native (managed MediaMTX) + Docker Compose (external MediaMTX).
- **Pure-function seams**: ffmpeg-args-builder, deriveStatus, buildAuthInternalUsers → highest test ROI.
- **Dependency injection**: MediaMTX stub server used in integration tests; ffmpeg spawn replaced via test-only hook.
- **Windows-first** RTSP TCP (UDP port mapping complex in Docker/Windows).
- **PID tracking + graceful shutdown**: all child processes explicitly killed on exit.

---

## Unresolved Questions

None blocking MVP. Known post-MVP items tracked in "Scope Boundaries" above.

---

## References

- **Tech Stack:** `docs/tech-stack.md`
- **System Architecture:** `docs/system-architecture.md` (data flow, status FSM, auth model)
- **Design System:** `docs/design-guidelines.md` (dark-mode dashboard, signal cyan accent)
- **Deployment Guide:** `docs/deployment-guide.md` (native + Docker quickstart, env reference)
- **Codebase Map:** `docs/codebase-summary.md` (module-by-module breakdown)
- **Implementation Plan:** `plans/260806-1349-rtsp-camera-simulator/plan.md` (6 phases, architecture decisions)
- **README:** Root `README.md` (quickstart, troubleshooting, manual E2E checklist)

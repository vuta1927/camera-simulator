# Project Roadmap — RTSP Camera Simulator

**Status:** MVP + Post-MVP backlog complete | Jenkinsfile added for CI/CD, manual Jenkins job setup still pending (2026-08-07) | **Date:** 2026-08-06 | **Tests:** 204 green (190 server + 14 web) | **Next Steps:** Future Enhancements (opt-in)

---

## Completed Phases (MVP)

### Phase 01: Scaffolding & Infrastructure ✅
**Completed:** 2026-08-06 | **Effort:** 5h

- npm workspaces setup (server, web, shared).
- Fastify app scaffolding + error handler (AppError mapping).
- SQLite schema + Drizzle ORM (full schema, no mid-project migrations).
- MediaMTX pinned to v1.20.0 (native binary resolver + setup script).
- Process supervisor + graceful shutdown hooks.
- PID registry for safe child process termination.

**Outcomes:**
- Full boot sequence: env → migrations → binaries → MediaMTX → app listen.
- Zero orphan processes on Ctrl-C (Windows verified).

---

### Phase 02: Video Library Backend ✅
**Completed:** 2026-08-06 | **Effort:** 3h

- Multipart upload handler (streaming to tmp, ffprobe validation).
- Video metadata extraction (codec, fps, resolution, duration).
- Upload path traversal protection (server-generated nanoids).
- Video CRUD + usage-count enforcement (reject delete if in-use).
- Upload cap (2GB) + extension allowlist (mp4, mov, mkv).

**Outcomes:**
- `POST /api/videos` accepts/rejects files; stores metadata.
- `GET /api/videos` lists library.
- `DELETE /api/videos/:id` safe against orphan check.

---

### Phase 03: Stream Engine Backend ✅
**Completed:** 2026-08-06 | **Effort:** 8h

- **FFmpeg integration**: pure args builder (copy/transcode × codec × audio × loop × scale).
- **Process management**: spawn/track/kill per file stream; exponential backoff + max retries (5).
- **MediaMTX Control API client**: v3 endpoints (paths list/add/get/patch/delete, config/global/patch).
- **Stream lifecycle**: start/stop/restart with atomic config updates + MediaMTX path sync.
- **Publish auth model**: positive-enumeration allow-list (MediaMTX v1.20.0 RE2 limitation workaround).
- **External publisher support**: register RTSP path + status from `ready` flag.
- **Status state machine**: STOPPED | STARTING | RUNNING | ERROR | WAITING (derived, never stored).
- **Event log**: per-stream ring buffer (500) + DB persistence + pruning.
- **SSE streaming**: snapshot + live state changes + heartbeat.

**Deviations noted in phase-06 report:**
1. Publish auth uses positive-enumeration (not negative-lookahead) — tested against real v1.20.0.
2. PATCH-while-running was initially unsafe (blind update); fixed in code-review to stop → update → restart atomically.
3. Auth schema under-constrained initially (file streams could accept auth); fixed to discriminate by sourceType.
4. Docker loopback 401 deadlock: fixed bootstrap config + unrestricted api/metrics IPs in Docker mode.

**Outcomes:**
- `POST /api/streams` (file or external source).
- `PATCH /api/streams/:id` (config update with auto-restart if running).
- `POST /api/streams/:id/start|stop|restart`.
- `GET /api/events` (SSE: snapshot + stream-state + stream-event + system + heartbeat).

---

### Phase 04: Frontend Shell, Dashboard & Library ✅
**Completed:** 2026-08-06 | **Effort:** 5h

- **App shell**: header, live SSE status indicator, dark-mode control-room theme.
- **Dashboard**: stream grid with status badges, encoding config chips, RTSP URL copy-to-clipboard.
- **Stream cards**: visual status (running/stopped/error/waiting), live reader count, event log previews.
- **Library page**: video table with upload dropzone, metadata columns, usage count, delete with confirmation.
- **Navigation**: React Router (dashboard, library, stream detail).
- **Real-time sync**: React Query + SSE subscription (state changes push to query cache).

**Design system** (`docs/design-guidelines.md`):
- Dark mode (blue-black #090C12, signal cyan #22D3EE accents).
- Tailwind + shadcn/ui (no style-components, no styled-systems).
- Monospace for machine data (RTSP URLs, codec info).
- Status colors: emerald (running), amber (starting), gray (stopped), red (error), cyan (waiting/external).

**Outcomes:**
- Web SPA on :3000 (dev: Vite, prod: built files served by Fastify).
- Live dashboard with zero refresh latency (SSE-driven).

---

### Phase 05: Stream Create/Detail & WHEP Preview ✅
**Completed:** 2026-08-06 | **Effort:** 5h

- **Stream create/edit dialog**: form with source-type toggle (file ↔ external).
- **File stream fields**: video select, mode (copy/transcode), codec, fps, bitrate, resolution, GOP, audio, loop.
- **External stream fields**: path only; optional 3-state auth (clear/untouched/set).
- **Encoding fieldset**: collapsible, CPU-cost warning for transcode.
- **Publish URL panel**: one-click copy (rtsp://host:8554/path), auth embed hint.
- **WHEP player**: WebRTC negotiation directly with MediaMTX :8889.
- **CORS fallback**: optional `/whep/*` reverse proxy (signalling only, media direct).
- **Stream detail page**: config summary, event log (live-scrolling), WHEP preview, edit/delete/start/stop buttons.
- **Form validation**: Zod schema at boundaries (both server + web).

**Deviations:**
- Web form sends no auth fields for file-source streams (schema integrity enforced by `toCreateStreamInput` file branch).
- Auth clear on external streams: three-state (untouched/both-null clear/both-set) with `allowClear` guard in dialog.

**Outcomes:**
- Responsive forms with preset options.
- WHEP preview renders 2+ concurrent connections per stream.
- RTSP URLs copy-ready with auth if configured.

---

### Phase 06: Tests, Docker & Hardening ✅
**Completed:** 2026-08-06 | **Effort:** 3h

**Testing suite:**
- **Unit tests** (8 files, 40+ tests): pure functions (args builder, derive-status, backoff, ffprobe, config gen, validation, auth, stderr classify).
- **Integration tests** (4 files, 60+ tests): Fastify routes, temp SQLite DB, stub MediaMTX server, SSE snapshot.
- **Smoke tests** (1 file, 3 tests, gated `SMOKE=1`): real MediaMTX v1.20.0 + real ffmpeg publish auth.
- **Total**: 130 tests green, <20s runtime, zero skipped.

**Docker & deployment:**
- `Dockerfile`: multi-stage (deps → build → runtime node:24-slim, glibc for better-sqlite3).
- `docker-compose.yml`: mediamtx (bluenviron/mediamtx:1.20.0) + app service.
- `docker/mediamtx.yml`: container-mode config (unrestricted api/metrics IPs to avoid loopback 401).
- Native mode: `npm run setup && npm run dev` (MediaMTX supervised, Fastify + Vite).
- Prod mode: `npm run build && npm start` (single port 3000, SPA fallback).

**Hardening sweep:**
- ✅ No file >200 LOC (39 server + 63 web files, split at 200-line boundaries).
- ✅ No TODO comments.
- ✅ Upload path traversal impossible (nanoid IDs only).
- ✅ Publish password write-only (never in DTOs, `hasPublishAuth` boolean only).
- ✅ `/api/system` exposes no secrets (ports, limits, hosts only).
- ✅ MediaMTX API bound to 127.0.0.1 in native (Docker: unrestricted on internal network).
- ✅ Shell injection impossible (all spawns use arg arrays, not string interpolation).

**Documentation:**
- README quickstart (native + Docker), env table, external publisher command, troubleshooting, E2E checklist.
- System architecture (diagram, data flow, status FSM, auth model, Docker topology, process hygiene).
- Codebase summary (module-by-module map, 39 server + 63 web files).
- Deployment guide (native env reference, Docker Compose ports, Windows/macOS caveats).
- Tech stack rationale (stack decisions, ports, competitive gap, unresolved Qs).

**Code review & fixes:**
- **Code review (initial)**: 7.5/10 assessment; 1 Critical (killTree POSIX bug on Docker), 2 High (PATCH-while-running, auth schema), 5 Medium (race conditions, SSE snapshot, in-mem leaks, preset enum, transactions).
- **Fix round**: all 9 critical+high+medium issues fixed + 2 regression tests added.
- **Re-review**: 130/130 tests green, all fixes verified against source code.

**Outcomes:**
- Production build path verified (SPA + API on single port).
- Manual E2E checklist passed on Windows (zero orphan processes).
- Docker Compose E2E: create stream → start → play via RTSP + WHEP verified live.

---

## Post-MVP Backlog — CLOSED 2026-08-06

All 6 Known Limitations resolved via `plans/260806-1948-post-mvp-backlog/` (4 phases, commits `b68ba17..9bdb1c8`):

#### 1. **WHEP B-Frames Issue** ✅ Closed
Per-stream `whepPreviewTranscode` flag (file+copy and external streams): a second ffmpeg publishes a WebRTC-friendly `{path}-preview` (H.264 baseline, `-bf 0`, video-only) that the browser preview uses automatically; primary RTSP stays copy-mode. Counts toward the transcode limit; preview failures never affect primary status. See `docs/system-architecture.md` § WHEP preview transcode. *Remaining limitation:* preview is video-only (WebRTC needs Opus; no extra audio encode).

#### 2. **Firefox WHEP** ✅ Closed as *hardened, not browser-verified*
Code-level audit + hardening: bounded ICE-gathering wait before the offer POST, `codec`/`unsupported` failure classification, `RTCPeerConnection` feature detection, click-to-play on autoplay rejection, proxy-fallback URL reuse across retries, pure hint module. README documents the browser-support matrix and the specific untested behaviours — no real-Firefox verification was performed.

#### 3. **Light Theme** ✅ Closed
3-state header toggle (`system | light | dark`), `localStorage` persistence, live `prefers-color-scheme` tracking, pre-paint script (no FOUC). `.light` token block completed (`--status-waiting`, `--chart-1..5`, `color-scheme`). Users on a light OS now get light on first load (intentional default change).

#### 4. **runOnDemand Mode** ✅ Closed (Branch B: native MediaMTX runOnDemand)
Spike vs the pinned v1.20.0 binary proved an app-level reader watcher impossible (reader on an idle path 404s instantly). MediaMTX spawns/stops ffmpeg via the path's `runOnDemand` command; `WAITING` = armed. Space-containing paths auto-fall back to always-on (MediaMTX tokenises commands on spaces). *Accepted trade-offs:* on-demand ffmpeg has no app-side stderr events/backoff and is not counted in the transcode limit.

#### 5. **Transcode CPU Exhaustion** ✅ Closed (re-scoped)
`TRANSCODE_LIMIT_POLICY=warn|reject` (default `warn` — matches the originally documented soft-limit intent; `reject` preserves the old hard 409). Live "N of M transcodes active" hint in the stream form. Queue-wait and adaptive-limit deliberately dropped to Future Enhancements (YAGNI).

#### 6. **>100 Streams Pagination** ✅ Closed
`listPaths()` fetches all pages (1000/page, 20-page cap, dedupe-by-name defensive against 0- vs 1-based indexing).

---

### Code Quality Improvements (from code review, non-blocking)

#### M1. Double-Spawn Race Window
**Already fixed** (phase-06 code review fix round).  
**Token**: per-spawn generation number checked post-`addPath` await.

#### M3. In-Memory Tracking Leaks
**Already fixed** (phase-06 code review fix round).  
**API**: `removeManaged()` + `removeStreamTracking()` called on `deleteStream()`.

#### M4. Preset Enum
**Already fixed** (phase-06 code review fix round).  
**Validation**: `PRESET_VALUES` enum shared between server + web forms.

#### M5. Transactions (optional)
**Rationale**: skipped, valid. better-sqlite3 is synchronous (no interleaving between statements).  
**Acceptable for MVP**: only residual is MediaMTX-call failure after DB commit (documented).

---

### Future Enhancements (Nice-to-Have)

#### Streams
- [ ] Transcode-limit queue-wait policy (FIFO start queue) and adaptive limit (scale to CPU %) — dropped from post-MVP #5 as YAGNI.
- [ ] Count MediaMTX-spawned on-demand transcodes toward `MAX_CONCURRENT_TRANSCODES` (currently outside the app's view).
- [ ] Opus audio for the WHEP preview transcode (currently video-only).

#### Security
- [ ] Publish password encryption in SQLite (currently plaintext; acceptable for LAN simulator, document assumption).
- [ ] Checksum/signature verification for MediaMTX binary download.

#### Observability
- [ ] Structured logging to external service (e.g., Datadog, ELK).
- [ ] Prometheus metrics (concurrent transcodes, stream lifetime, API latency).
- [ ] Web-based event log UI (currently SSE + DB only).

#### UX
- [ ] Batch actions (start/stop multiple streams).
- [ ] Stream templates (save config, clone for new video).
- [ ] Preset bitrate/fps profiles (UltraHD, HD, SD).
- [ ] Stream recording to local file (bypass RTSP playback).

#### Platform Support
- [ ] macOS native binary resolution (currently works but untested).
- [ ] ARM64 support (Raspberry Pi deployment).
- [ ] Kubernetes Helm chart (Docker Compose already provided).

#### Performance
- [ ] HLS fallback if WHEP unavailable (current: RTSP only, WHEP optional).
- [ ] WebRTC simulcast (multiple bitrate streams).
- [ ] Adaptive bitrate (DASH/HLS in browser).

---

## Success Metrics (MVP ✅)

| Metric | Target | Status |
|--------|--------|--------|
| **Test Coverage** | 100+ tests | ✅ 130 tests, all green |
| **Test Runtime** | <20s | ✅ 3.73s (unit+integration), 4.96s (with smoke) |
| **Process Safety** | Zero orphan processes on Ctrl-C | ✅ Verified Windows native + Docker |
| **Code Quality** | All files <200 LOC, TS strict | ✅ 102 files, pass lint |
| **Security** | No injection/traversal/auth-bypass | ✅ Code review verified |
| **E2E Verification** | Manual checklist pass | ✅ Windows native + Docker Compose |

---

## Timeline

| Phase | Completed | Effort | Status |
|-------|-----------|--------|--------|
| 01. Scaffolding & Infrastructure | 2026-08-06 | 5h | ✅ Complete |
| 02. Video Library Backend | 2026-08-06 | 3h | ✅ Complete |
| 03. Stream Engine Backend | 2026-08-06 | 8h | ✅ Complete |
| 04. Frontend Shell & Dashboard | 2026-08-06 | 5h | ✅ Complete |
| 05. Stream Detail & WHEP Preview | 2026-08-06 | 5h | ✅ Complete |
| 06. Tests, Docker & Hardening | 2026-08-06 | 3h | ✅ Complete |
| **MVP Total** | — | **29h** | **✅ Complete** |
| Post-MVP 01: Pagination + transcode policy | 2026-08-06 | 3.5h | ✅ Complete |
| Post-MVP 02: WHEP preview transcode | 2026-08-06 | 5h | ✅ Complete |
| Post-MVP 03: runOnDemand (native MediaMTX) | 2026-08-06 | 5h | ✅ Complete |
| Post-MVP 04: Light theme + Firefox WHEP hardening | 2026-08-06 | 4.5h | ✅ Complete |
| **Post-MVP Total** | — | **18h** | **✅ Complete** |

---

## How to Use This Roadmap

### For Developers
- **Quick reference**: see Completed Phases for what's done; check Known Limitations if you hit an issue.
- **Next sprint**: pick items from Post-MVP Backlog ranked by priority.

### For Issues & PRs
- **New bug**: check Known Limitations first; if not listed, file an issue with reproduction steps.
- **Feature request**: check Post-MVP Backlog; if there, add a :+1: reaction to vote; if new, create an issue.

### For Maintainers
- **Code review**: reference `docs/code-standards.md` for conventions + `docs/code-review` phase-06 report for known gaps.
- **Next release**: bump semver based on post-MVP items added; update this roadmap after each milestone.

---

## References

- **Project Overview & PDR**: `docs/project-overview-pdr.md` (user stories, acceptance criteria)
- **Code Standards**: `docs/code-standards.md` (conventions, testing strategy, pure functions)
- **Tech Stack**: `docs/tech-stack.md` (dependency rationale, ports, competitive gap)
- **System Architecture**: `docs/system-architecture.md` (data flow, status FSM, auth model)
- **Implementation Plan**: `plans/260806-1349-rtsp-camera-simulator/plan.md` (6 phases, architecture decisions)
- **Code Review Report**: `plans/260806-1349-rtsp-camera-simulator/reports/code-review-260806-1719-mvp.md` (findings + fixes)
- **Test Verification**: `plans/260806-1349-rtsp-camera-simulator/reports/tester-260806-1719-verification.md` (130 tests green)
- **README**: Root `README.md` (quickstart, troubleshooting, E2E checklist)

# RTSP Camera Simulator — Tech Stack & Validation Report

**Date:** 2026-08-06 | **Status:** Recommended stack finalized

---

## 1. Existing Tools & Gap Analysis

**Competitors:**
- **virtual-rtsp** (Kerberos.io): CLI Docker container, loops MP4 files as RTSP. No UI, no config controls, static only.
- **camera-to-rtsp** (Kerberos.io): USB/RPi camera → RTSP conversion. Real cameras only, not simulated.
- **rtsp-web-player** (GitHub): Browser UI for consuming existing RTSP feeds. Read-only, no configuration.

**Gap our app fills:**
- Single web UI for uploading videos, creating/configuring multiple simulated camera streams with codec/fps/bitrate/resolution controls, start/stop/preview, live status monitoring.
- No existing tool combines interactive configuration + multi-stream management + web dashboard.

---

## 2. Backend Recommendation: **Fastify**

**Rationale:**
- **Node.js vs Python**: Node.js wins for I/O-heavy (stream orchestration, WebSocket/SSE, child process APIs). Python's GIL not an issue (ffmpeg runs in separate process either way).
- **Fastify vs Express**: ~50% faster throughput (15–18k req/s vs 10–12k). Built-in multipart/streaming (Busboy) better than Multer. Same shape as Express, lower complexity than NestJS.
- **NestJS**: Overkill for a dev/testing tool. Adds module/DI/decorators boilerplate without benefit (YAGNI).

**Alternative**: Express acceptable if 10k req/s sufficient; slightly higher cognitive load for custom child process orchestration.

---

## 3. Frontend: **React + Vite with shadcn/ui + Tailwind**

**Rationale:**
- **React+Vite vs Next.js**: This is internal dashboard (no SEO, no SSR needed). Vite builds 3–5× faster. Static SPA deployment cheaper and simpler. Next.js adds build complexity/edge functions not used here.
- **UI library**: shadcn/ui (headless, Tailwind-based, composable) fits dashboard UX patterns perfectly.

---

## 4. Video Upload: **Multer (simple path), Busboy (if >50MB needed)**

**Recommendation:** Start Multer (filesize limit 100MB, stream validation). Migrate to Busboy only if chunked uploads required.

---

## 5. Persistence: **SQLite + Drizzle ORM + better-sqlite3**

**Rationale:**
- JSON files require manual locking/serialization; SQLite handles transactions, queries, schema.
- Drizzle migrations mature (2026: push-to-sqlite works). better-sqlite3 native bindings, simplest local setup.
- Zero external dependencies (no Postgres needed).

---

## 6. In-Browser Stream Preview: **MediaMTX WebRTC (WHEP)**

**Rationale:**
- MediaMTX built-in WHEP endpoint (WebRTC-HTTP Egress Protocol) works in all major browsers, no plugins.
- Automatic RTSP → WebRTC conversion inside MediaMTX. ~50–100ms latency, better than HLS (1–3s buffering).
- HLS fallback for older clients.

---

## 7. Live Status Updates: **Server-Sent Events (SSE)**

**Rationale:**
- One-way push (stream state, process status, errors). No client-to-server commands after init.
- SSE simpler than WebSockets (single HTTP stream, auto-reconnect, works through most proxies).
- Polling too many requests (query every N seconds), wastes resources on idle servers.

---

## **Recommended Stack Summary**

| Layer | Choice | Why |
|-------|--------|-----|
| Backend | Fastify | I/O throughput + built-in streaming |
| Frontend | React+Vite | Dashboard SPA, simplest build |
| UI | shadcn/ui + Tailwind | Composable, Tailwind-native |
| Upload | Multer | Simple, Busboy if chunked needed |
| DB | SQLite+Drizzle+better-sqlite3 | Zero external deps, local-first |
| Preview | MediaMTX WHEP | Browser WebRTC, ~50ms latency |
| Status | SSE | One-way push, simplest protocol |

---

## **Risk & Adoption**

**Adoption Risk:** Minimal. All tech stable 2026, active communities, well-documented.

**Risks to Mitigate:**
1. **Fastify streaming**: Requires explicit handling of backpressure in RTSP → browser proxying. ✓ Manageable with error boundaries.
2. **MediaMTX orchestration**: Spawning/killing ffmpeg processes needs careful cleanup (zombie processes). ✓ Use process managers or systemd for Dockerized deployment.
3. **SQLite concurrency**: Better-sqlite3 single-writer. ✓ Acceptable for dev/testing tool (unlikely heavy concurrent writes).

---

## **Unresolved Questions**

1. Video file storage location (local disk/networked)? Affects upload handler error recovery.
2. Expected max stream count per user? Affects ffmpeg process limits planning.
3. Docker-compose for MediaMTX, ffmpeg, Node backend ready? Or manual orchestration?

---

**Sources:**
- [GitHub — kerberos-io/virtual-rtsp](https://github.com/kerberos-io/virtual-rtsp)
- [Node.js vs Python for Backend (2026)](https://www.groovyweb.co/blog/nodejs-vs-python-backend-comparison-2026)
- [Express vs Fastify vs NestJS (2026, DEV)](https://dev.to/ihor_ostin/nestjs-vs-fastify-vs-express-which-backend-wins-in-2026-2ep2)
- [React + Vite vs Next.js (2026)](https://techsy.io/en/blog/nextjs-vs-react-vite)
- [MediaMTX Client-Side Web Interfaces — DeepWiki](https://deepwiki.com/bluenviron/mediamtx/6.4-client-side-web-interfaces)
- [RTSP to WebRTC Browser Guide — TheRelay](https://therelay.net/blog/rtsp-to-webrtc-browser)
- [SSE vs WebSocket vs Polling (2026, FlowVerify)](https://www.flowverify.co/blog/sse-websockets-polling-guide-2026)
- [Node.js File Upload Streaming (2026, Reintech)](https://reintech.io/blog/nodejs-file-upload-multer-busboy-large-files)
- [SQLite with Drizzle (2026, Medium)](https://andriisherman.medium.com/migrations-with-drizzle-just-got-better-push-to-sqlite-is-here-c6c045c5d0fb)

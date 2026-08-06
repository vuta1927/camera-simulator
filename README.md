# RTSP Camera Simulator

Simulate IP camera RTSP streams from uploaded video files or external publishers, with a dark control-room dashboard. Backed by [MediaMTX](https://github.com/bluenviron/mediamtx) (pinned v1.20.0) for RTSP/WebRTC serving and FFmpeg for stream publishing.

## Quickstart (native)

```bash
npm install
npm run setup   # downloads the pinned MediaMTX binary into bin/ (idempotent)
npm run dev      # Fastify API (:3000), MediaMTX (child process), Vite dev server (:5173)
```

Open http://localhost:5173. Health check: `curl http://localhost:3000/api/health`.

Production build (single process, serves the built SPA on :3000):
```bash
npm run build && npm start
```

## Quickstart (Docker Compose)

No local ffmpeg/mediamtx install needed — MediaMTX runs as its own container.

```bash
docker compose up -d --build
```

Open http://localhost:3000. See `docs/deployment-guide.md` for the full port/env table and the Windows/macOS Docker Desktop WebRTC caveat (no `--network=host`).

## Environment

Copy `.env.example` to `.env` for native runs and adjust as needed. Full reference (native vs Docker) in `docs/deployment-guide.md`.

| Var | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Fastify HTTP port |
| `PUBLIC_HOST` | `127.0.0.1` | Host used to build RTSP/WHEP URLs shown to users |
| `RTSP_PORT` | `8554` | MediaMTX RTSP listen port |
| `MEDIAMTX_API_PORT` | `9997` | MediaMTX Control API (localhost only, native) |
| `WEBRTC_PORT` | `8889` | MediaMTX WebRTC/WHEP port |
| `DATA_DIR` | `./data` | SQLite DB, uploads, generated MediaMTX config |
| `MEDIAMTX_PATH` | _(auto)_ | Override path to a `mediamtx` binary (native) |
| `MEDIAMTX_MANAGED` | `1` | `1`: this process spawns/supervises mediamtx (native). `0`: mediamtx runs separately (Docker) |
| `MEDIAMTX_API_URL` | _(unset)_ | Control API base URL when `MEDIAMTX_MANAGED=0`, e.g. `http://mediamtx:9997` |
| `FFMPEG_PATH` / `FFPROBE_PATH` | _(auto)_ | Override bundled `ffmpeg-static` / `ffprobe-static` binaries |

## Ports

| Port | Purpose |
|---|---|
| 3000 | Web dashboard + REST API + SSE |
| 8554 | MediaMTX RTSP |
| 8889 | MediaMTX WebRTC/WHEP |
| 8189/udp | MediaMTX WebRTC ICE media (Docker only — native uses ephemeral local UDP) |
| 9997 | MediaMTX Control API — localhost-only (native) / internal-network-only (Docker), never expose publicly |

## Project layout

```
server/   Fastify API, MediaMTX/FFmpeg process management, SQLite (Drizzle ORM)
web/      Vite + React + TypeScript dashboard
shared/   TypeScript types shared between server and web (source only, no build step)
scripts/  Setup scripts (MediaMTX binary download)
docker/   Docker Compose's MediaMTX config
```
See `docs/system-architecture.md` for the data-flow/status-state-machine diagram and `docs/codebase-summary.md` for the full module map.

## Scripts

- `npm run setup` — download the pinned MediaMTX binary for your platform into `bin/` (no-op if already present)
- `npm run dev` — run server + web in watch mode (native)
- `npm run build` — production build (web SPA + server)
- `npm start` — run the production server (serves the built SPA)
- `npm test` — run the server test suite (unit + integration, < 20s, no real ffmpeg/mediamtx spawn)
- `SMOKE=1 npm test` — adds a suite that boots the real pinned MediaMTX binary and proves publish-auth against it
- `npm run lint` — typecheck both workspaces

## External publisher usage

Create an "External Publisher" stream in the UI (or `POST /api/streams` with `sourceType: "external"`), then point any RTSP encoder at the shown publish URL:

```bash
ffmpeg -re -i in.mp4 -c copy -rtsp_transport tcp -f rtsp rtsp://<host>:8554/<path>
```

Codec, resolution, frame rate and bitrate are whatever the publisher sends — nothing is re-encoded server-side. If you configured publish credentials for that stream, embed them in the URL: `rtsp://user:pass@<host>:8554/<path>`. RTSP transport is TCP-only by design (see `docs/tech-stack.md`).

## On-demand streams

File streams can enable **Start on demand**: after Start the stream shows `WAITING` (armed) and MediaMTX spawns ffmpeg only when the first viewer connects, stopping it `ON_DEMAND_GRACE_MS` (default 10s) after the last viewer leaves — big CPU savings when most of many streams sit idle. Caveats: the on-demand ffmpeg is owned by MediaMTX, so per-process stderr events/backoff logs don't appear in the stream event log, and installs where the video or ffmpeg path contains spaces automatically fall back to always-on (an error event explains why).

## Requirements

- Node.js >= 20 (native) or Docker + Compose v2 (Docker)
- No native `ffmpeg`/`mediamtx` install required for native mode — resolved automatically via npm packages / `npm run setup`

## Troubleshooting

**`ffmpeg`/`ffprobe` not found or fails to run**
`bin/ffmpeg-binaries.ts` verifies both at boot and logs the resolved path + version. If it fails, set `FFMPEG_PATH`/`FFPROBE_PATH` to a known-good binary, or re-run `npm install` (the `ffmpeg-static`/`ffprobe-static` postinstall downloads the platform binary).

**`mediamtx binary not found`**
Native mode only — run `npm run setup`, or set `MEDIAMTX_PATH` to an existing binary. (Docker mode doesn't need this; MediaMTX runs as its own container.)

**Port already in use**
Change `PORT`/`RTSP_PORT`/`MEDIAMTX_API_PORT`/`WEBRTC_PORT` in `.env` (native) or `docker-compose.yml` (Docker) — all four must stay consistent between the app and the values baked into the generated/mounted MediaMTX config.

**Browser support for the WHEP preview**

| Browser | Status |
|---|---|
| Chrome / Edge (desktop) | Verified (manual E2E) |
| Firefox | Code-hardened (ICE gathering waited, codec failures classified, feature detection) — **not verified on a real browser** |
| Safari | Untested |

Untested behaviours on non-Chromium browsers: ICE connectivity without TURN across subnets, H.264 profile negotiation strictness, WHEP `Location`-header handling, autoplay policy differences (a click-to-play overlay appears if autoplay is rejected). RTSP playback via VLC/ffplay is browser-independent and always available.

**WHEP preview stuck on "connecting…" or CORS errors**
Try `WHEP_PROXY=1` (same-origin `/whep/*` reverse proxy — signalling only, media still flows directly over WebRTC). In Docker on Windows/macOS, confirm `8189/udp` isn't blocked by a host firewall (see `docs/deployment-guide.md`).

**WHEP preview fails for a copy-mode source, but RTSP playback (VLC/ffplay) works fine**
Some copy-mode sources (B-frames, certain profiles) don't negotiate cleanly over WebRTC even though the RTSP stream itself is fine. Enable **Browser preview transcode** on that stream (edit dialog): a second ffmpeg publishes a WebRTC-friendly `{path}-preview` (H.264 baseline, no B-frames, video-only) that the browser preview uses automatically — the primary RTSP path stays copy-mode and is unaffected. The preview transcode counts toward `MAX_CONCURRENT_TRANSCODES`.

**Orphan `ffmpeg`/`mediamtx` processes after Ctrl-C**
Stop the app with a real `Ctrl-C` in its own terminal (SIGINT to the whole foreground process group) rather than killing a wrapping shell/job from another terminal — the latter doesn't always propagate the signal through `npm run start` → `node`. Verify via Task Manager / `tasklist` (Windows) or `ps` (Linux/macOS) that no `ffmpeg`/`mediamtx` processes remain; if any do, `taskkill /PID <pid> /T /F` (Windows) or `kill <pid>` (Linux/macOS) individually — this should not happen in normal shutdown.

## Manual E2E checklist

Run once per platform after any change to process lifecycle, MediaMTX config, or the WHEP path:

1. `npm run setup && npm run dev` (or `docker compose up -d --build`)
2. Upload a video (Library page) → confirm codec/resolution/duration/fps show correctly
3. Create a file stream in **copy** mode → **Start** → dashboard shows `RUNNING` within ~5s
4. Play the RTSP URL in VLC or `ffplay rtsp://<host>:8554/<path>` — video renders
5. WHEP preview on the dashboard card and the detail page both render — open the detail page in two browser tabs/windows simultaneously and confirm both play
6. Create an external-publisher stream → shows `WAITING` → publish with the ffmpeg one-liner above → shows `RUNNING`; stop the publisher → back to `WAITING`
7. If you set publish auth on that stream: confirm publishing **with** credentials works and **without** is rejected; confirm a *different*, non-auth'd external stream still accepts anonymous publish
8. Stop everything, `Ctrl-C` the dev process — confirm zero orphan `ffmpeg`/`mediamtx` processes remain (Task Manager/`tasklist` or `ps`)

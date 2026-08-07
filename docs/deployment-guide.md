# Deployment Guide — RTSP Camera Simulator

Two supported deployments: native (Windows/Linux/macOS, `MEDIAMTX_MANAGED=1`, default) and Docker Compose (`MEDIAMTX_MANAGED=0`). Both serve the same app; only MediaMTX's process ownership differs.

## Native

### Prerequisites
- Node.js >= 20 (developed/tested on Node 24)
- Internet access for `npm run setup` (downloads the pinned MediaMTX v1.20.0 binary once)
- No system `ffmpeg`/`ffprobe` install needed — bundled via `ffmpeg-static`/`ffprobe-static` npm packages

### Development
```bash
npm install
npm run setup       # downloads bin/mediamtx(.exe) — idempotent, skips if already present
npm run dev          # Fastify API (:3000) + native MediaMTX (child process) + Vite dev server (:5173)
```
Open http://localhost:5173. The Vite dev server proxies `/api` and `/whep` to `:3000`.

### Production (single process, serves the built SPA)
```bash
npm run build        # tsc + vite build (web) → web/dist ; tsc + esbuild bundle (server) → server/dist/index.js
npm start             # node server/dist/index.js — serves API + SPA on :3000
```
`NODE_ENV=production` is required for the SPA static-serving + deep-link fallback path in `server/src/app.ts` (`npm start` sets this via the server's own start script environment; set it explicitly if invoking `node server/dist/index.js` directly).

### Data
SQLite DB, uploaded videos, and the generated MediaMTX config all live under `DATA_DIR` (default `./data`, gitignored). Back up this directory to preserve the stream library between runs.

## Docker Compose

### Prerequisites
- Docker Desktop (Windows/macOS) or Docker Engine (Linux) with Compose v2
- No `npm run setup` needed — MediaMTX runs as its own container (`bluenviron/mediamtx:1.20.0`, same version pin as native)

### Run
```bash
docker compose up -d --build
```
This builds the app image (multi-stage `Dockerfile`) and starts two services:

| Service | Image | Host ports |
|---|---|---|
| `mediamtx` | `bluenviron/mediamtx:1.20.0` | 8554 (RTSP), 8889 (WebRTC/WHEP), 8189/udp (ICE) |
| `app` | built from `Dockerfile` | 3000 (SPA + API) |

The Control API (9997) is **not** published to the host — it's only reachable from `app` over the internal compose network (`http://mediamtx:9997`, set via `MEDIAMTX_API_URL`), matching the native deployment's loopback-only exposure.

Open http://localhost:3000. RTSP/WHEP URLs shown in the UI use `PUBLIC_HOST=localhost` (set in `docker-compose.yml`) since MediaMTX's ports are published directly to the host.

Data persists in the named Docker volume `camera-simulator-data`, mounted into `app` as `/app/data` (DB, uploaded videos). A named volume (not a bind mount) is used so data survives regardless of which directory `docker-compose.yml` is checked out into (e.g. a CI/CD workspace that gets rebuilt) — never run `docker compose down -v`, it deletes the volume. MediaMTX itself is stateless — its config keeps `paths: {}`, so the `app` container re-registers every stream's path from the DB on every boot / MediaMTX restart.

#### Backup / restore

```bash
# Backup
docker run --rm -v camera-simulator-data:/data -v "$(pwd)":/backup alpine \
  tar czf /backup/camera-simulator-data-backup.tar.gz -C / data

# Restore (into a fresh/empty volume)
docker run --rm -v camera-simulator-data:/data -v "$(pwd)":/backup alpine \
  sh -c "cd / && tar xzf /backup/camera-simulator-data-backup.tar.gz"
```

#### Migrating from an older bind-mount deployment

If this server previously ran with the old `./data:/app/data` bind mount (pre named-volume), migrate its contents into the volume once, before the first `docker compose up -d --build` with the current compose file:

```bash
docker compose down          # stop app; mediamtx is stateless, unaffected
docker volume create camera-simulator-data
docker run --rm -v "$(pwd)/data":/from -v camera-simulator-data:/to alpine \
  sh -c "cp -a /from/. /to/"
docker compose up -d --build
```

Verify: `docker run --rm -v camera-simulator-data:/data alpine ls -la /data` should list `app.db`, `uploads/`, etc.

### Stop
```bash
docker compose down
```

### Windows/macOS Docker Desktop WebRTC caveat
`--network=host` isn't available on Docker Desktop, so `docker/mediamtx.yml` sets `webrtcAdditionalHosts: [localhost]` + `webrtcIPsFromInterfaces: false` so ICE candidates advertise `localhost` (reachable via the published `8189/udp` port) instead of the container's internal bridge IP, which the host browser could never route to. If WHEP preview still fails to connect, verify `8189/udp` isn't blocked by a host firewall.

### Rebuilding after a code change
```bash
docker compose up -d --build
```

## Environment variables

| Var | Default | Native | Docker |
|---|---|---|---|
| `PORT` | `3000` | ✓ | ✓ (mapped to host 3000) |
| `HOST` | `0.0.0.0` | ✓ | ✓ |
| `PUBLIC_HOST` | `127.0.0.1` | ✓ | set to `localhost` in compose |
| `NODE_ENV` | `development` | set `production` for `npm start` | `production` (set in compose) |
| `RTSP_PORT` | `8554` | ✓ | ✓ |
| `MEDIAMTX_API_PORT` | `9997` | ✓ | ✓ (internal only) |
| `WEBRTC_PORT` | `8889` | ✓ | ✓ |
| `MEDIAMTX_PATH` | _(auto)_ | override native binary path | unused |
| `MEDIAMTX_MANAGED` | `1` | `1` (this process spawns mediamtx) | `0` (compose owns the mediamtx container) |
| `MEDIAMTX_API_URL` | _(unset)_ | unused | `http://mediamtx:9997` (compose) |
| `FFMPEG_PATH` / `FFPROBE_PATH` | _(auto)_ | override bundled binaries | override bundled binaries |
| `DATA_DIR` | `./data` | ✓ | `/app/data` (named volume `camera-simulator-data`) |
| `MAX_UPLOAD_BYTES` | `2147483648` (2 GiB) | ✓ | ✓ |
| `MAX_CONCURRENT_TRANSCODES` | `4` | ✓ | ✓ |
| `TRANSCODE_LIMIT_POLICY` | `warn` | `warn` proceeds past the limit + logs a warn event; `reject` returns 409 | same |
| `ON_DEMAND_GRACE_MS` | `10000` | how long MediaMTX keeps an on-demand ffmpeg alive after the last viewer leaves | same |
| `POLL_INTERVAL_MS` | `1000` | ✓ | ✓ |
| `WHEP_PROXY` | `0` | set `1` to enable the `/whep/*` same-origin CORS fallback | same |

## Testing

```bash
npm test                 # server unit + integration suite (< 20s, no real ffmpeg/mediamtx spawn)
SMOKE=1 npm test          # adds the real-MediaMTX-binary publish-auth smoke suite (~5s more)
```
`pretest` regenerates the small fixture mp4 (via `ffmpeg-static`, idempotent) before every run.

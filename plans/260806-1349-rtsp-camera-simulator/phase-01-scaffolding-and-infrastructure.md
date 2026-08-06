# Phase 01 — Scaffolding & Infrastructure

## Context links
- `docs/tech-stack.md` (BINDING), `docs/design-guidelines.md` §1–3 (tokens)
- `plans/reports/researcher-260806-1328-mediamtx.md` (API v3, config keys, gotchas)
- `plans/reports/researcher-260806-1328-stack-validation.md`

## Overview
- **Priority:** P1 | **Status:** complete | **Effort:** 5h
- Monorepo skeleton, DB schema (complete, final), MediaMTX binary acquisition + config generation + supervision, ffmpeg binary resolution, boot/shutdown lifecycle. Nothing user-visible except `/api/health` and a blank themed SPA shell.

## Key insights
- MediaMTX has **no config hot-reload**; runtime path changes go through Control API. Config file is written once at boot from a generator (idempotent overwrite).
- **Version pinned to v1.20.0** (spike-verified on Windows). Config key names changed across versions (`protocols`→`rtspTransports`, `api: yes`+`apiAddress`); still surface mediamtx stderr verbatim on early exit as a guard against future bumps.
- Spike-verified minimal config starts clean on Windows with the API responsive in <3s — do not over-specify the YAML.
- Full schema now = zero migrations later. `data/` is gitignored except `.gitkeep`.
- `shared/` shipped as TS source (server `tsconfig` paths + vite `resolve.alias`) — no build step, no version skew.

## Requirements
**Functional**
- `npm run setup` downloads MediaMTX for the host platform into `bin/` (skip if present or `MEDIAMTX_PATH` set), verifies by running `--version`.
- `npm run dev` starts: Fastify :3000 (API + SSE + static SPA in prod), MediaMTX child process, Vite dev server :5173 with `/api` proxy → 3000.
- `GET /api/health` → `{ ok, mediamtx: { running, version }, ffmpeg: { path, ok } }`.
- SIGINT/SIGTERM → kill MediaMTX (+ any children) before exit; exit code 0.

**Non-functional**
- Files < 200 LOC, kebab-case. Strict TS (`strict: true`, `noUncheckedIndexedAccess`).
- No hardcoded ports: all via `config/env.ts` with defaults.

## Architecture

```
server/src/index.ts ──► app.ts (fastify factory)
        │                 ├─ config/env.ts (zod-parsed process.env)
        │                 ├─ db/client.ts  ──► db/schema.ts (drizzle)
        │                 └─ routes: system/system-routes.ts
        └─ lifecycle: mediamtx/binary-resolver → config-generator → process-supervisor
                      shutdown: utils/process-kill.ts (taskkill /T /F | SIGINT→SIGKILL)
```

**Env contract** (`.env.example`): `PORT=3000`, `HOST=0.0.0.0`, `PUBLIC_HOST=127.0.0.1`, `RTSP_PORT=8554`, `MEDIAMTX_API_PORT=9997`, `WEBRTC_PORT=8889`, `DATA_DIR=./data`, `MEDIAMTX_PATH=`, `FFMPEG_PATH=`, `FFPROBE_PATH=`, `MAX_UPLOAD_BYTES=2147483648`, `MAX_CONCURRENT_TRANSCODES=4`, `POLL_INTERVAL_MS=1000`.

**DB schema** (final for whole plan):
- `videos`: id(text pk, nanoid) · original_name · stored_path · size_bytes · duration_sec(real) · video_codec · audio_codec(null) · width · height · fps(real) · bitrate_kbps · created_at(int ms)
- `streams`: id · name · path(unique) · source_type(`file`|`external`) · video_id(fk→videos, null) · mode(`copy`|`transcode`) · video_codec(`h264`|`h265`) · fps · bitrate_kbps · width · height · gop · preset · audio_mode(`copy`|`aac`|`none`) · audio_bitrate_kbps · loop(int bool) · publish_user(null) · publish_pass(null) · desired_state(`running`|`stopped`) · created_at · updated_at
- `stream_events`: id(autoinc) · stream_id(fk, cascade delete) · ts(int ms) · level(`info`|`warn`|`error`|`ok`) · message — pruned to last 500 per stream.

**Generated `data/mediamtx.yml`** (header comment: "generated, do not edit"): `logLevel: info`, `api: yes` + `apiAddress: 127.0.0.1:9997`, `rtsp: yes` + `rtspAddress: :8554` + `rtspTransports: [tcp]`, `webrtc: yes` + `webrtcAddress: :8889` + `webrtcLocalUDPAddress: :8189` + `webrtcAllowOrigin: '*'`, `hls: no`, `rtmp: no`, `srt: no`, `paths: {}`.

> **Spike-verified (v1.20.0, Windows):** the minimal set `api: yes` / `apiAddress: 127.0.0.1:9997` / `rtspAddress: :8554` / `webrtcAddress: :8889` / `paths: {}` starts clean and the API answers in <3s. The remaining keys above are accepted additions — if any future version rejects one, drop it rather than fighting it.

**MediaMTX release pin:** `MEDIAMTX_VERSION = '1.20.0'`. Asset URL: `https://github.com/bluenviron/mediamtx/releases/download/v1.20.0/mediamtx_v1.20.0_{os}_{arch}.{ext}` — `windows_amd64.zip`, `linux_amd64.tar.gz`, `linux_arm64.tar.gz`, `darwin_amd64.tar.gz`, `darwin_arm64.tar.gz`. Docker (phase 06) uses `bluenviron/mediamtx:1.20.0` — same pin, no `latest`.

**Design tokens**: copy §1.1/§1.2 CSS vars verbatim into `web/src/index.css`; map `status.*` + `chart.*` into `tailwind.config.ts` `colors`; fonts per §2 (Google Fonts `@import` + `fontFamily` display/sans/mono); `--radius` wiring per shadcn defaults.

## Related code files
**Create**
- root: `package.json` (workspaces server/web/shared, scripts: setup/dev/build/start/test/lint), `tsconfig.base.json`, `.gitignore`, `.env.example`, `README.md` (quickstart), `bin/.gitkeep`, `data/.gitkeep`
- `scripts/setup-mediamtx.mjs` — platform detect (win/linux/darwin × x64/arm64), download pinned v1.20.0 release tarball/zip from GitHub (URL pattern above), extract to `bin/`, chmod, verify `--version` reports `1.20.0`
- `shared/src/stream-types.ts`, `shared/src/video-types.ts`, `shared/src/api-types.ts`, `shared/src/sse-types.ts`, `shared/package.json`
- `server/`: `package.json`, `tsconfig.json`, `drizzle.config.ts`, `src/index.ts`, `src/app.ts`, `src/config/env.ts`, `src/db/client.ts`, `src/db/schema.ts`, `src/db/migrate.ts`, `src/mediamtx/binary-resolver.ts`, `src/mediamtx/config-generator.ts`, `src/mediamtx/process-supervisor.ts`, `src/media/ffmpeg-binaries.ts`, `src/system/system-routes.ts`, `src/utils/process-kill.ts`, `src/utils/logger.ts`
- `web/`: `package.json`, `vite.config.ts`, `tsconfig.json`, `tailwind.config.ts`, `postcss.config.js`, `components.json` (shadcn), `index.html`, `src/main.tsx`, `src/app.tsx`, `src/index.css`, `src/lib/utils.ts`

**Modify** — none (greenfield). Root `scripts/` already holds unrelated CK tooling; do not touch it beyond adding `setup-mediamtx.mjs`.

## Implementation steps
1. Root `package.json` with workspaces + scripts (`setup`, `dev` = concurrently server+web, `build`, `start`, `test`, `lint`). Add `tsconfig.base.json` with `paths: { "@shared/*": ["shared/src/*"] }`.
2. `shared/src/*`: enums/unions (`StreamStatus`, `SourceType`, `StreamMode`, `AudioMode`), DTOs (`StreamDto`, `VideoDto`, `CreateStreamInput`), SSE payload types. Types only + a few `const` maps.
3. `server`: install fastify, @fastify/multipart, @fastify/static, drizzle-orm, better-sqlite3, ffmpeg-static, ffprobe-static, zod, nanoid, undici(built-in fetch ok), tsx, vitest. Write `env.ts` (zod schema, throws with readable message on bad env).
4. `db/schema.ts` per spec above; `drizzle.config.ts` → `server/drizzle/`; generate migration; `db/migrate.ts` runs migrations on boot (idempotent); `db/client.ts` opens `data/app.db` with `PRAGMA journal_mode=WAL; foreign_keys=ON`.
5. `scripts/setup-mediamtx.mjs`: `MEDIAMTX_VERSION = '1.20.0'`, asset name matrix (see above), stream download → extract → verify `--version` matches the pin. Idempotent; `--force` flag re-downloads.
6. `mediamtx/binary-resolver.ts`: `MEDIAMTX_PATH` → `bin/mediamtx(.exe)` → PATH lookup → throw actionable error ("run npm run setup").
7. `mediamtx/config-generator.ts`: pure fn `buildMediamtxConfig(env) → string` (YAML text, no yaml lib needed — fixed shape); writer `writeMediamtxConfig(dir, env)`.
8. `mediamtx/process-supervisor.ts`: spawn `<bin> <configPath>`, `windowsHide`, pipe stdout/stderr → logger (prefix `[mediamtx]`), expose `{ start, stop, isRunning, version }`; if exit within 3s of start → throw with last 20 stderr lines. Restart-on-crash with 2s fixed delay, max 3 attempts, then mark degraded (surfaced in `/api/health`).
9. `media/ffmpeg-binaries.ts`: resolve ffmpeg/ffprobe paths (env override → static pkg path, unpacked-asar-safe), `verifyBinaries()` runs `-version` once at boot, caches result.
10. `utils/process-kill.ts`: `killTree(pid)` — win32 `taskkill /PID <pid> /T /F` via spawn; posix `kill(-pgid,'SIGINT')` then `SIGKILL` after 5s. Central PID registry `registerChild/unregisterChild` used by shutdown hook in `index.ts` (SIGINT, SIGTERM, uncaughtException).
11. `app.ts`: fastify factory (logger, error handler → `{ error: { code, message } }`, `@fastify/static` serving `web/dist` in production + SPA fallback). `system-routes.ts`: `GET /api/health`, `GET /api/system` (ports, publicHost, rtspBase, whepBase, limits).
12. `web`: scaffold Vite React TS, Tailwind, shadcn init (`components.json`, `lib/utils.ts` cn). Paste tokens from design-guidelines §1.1/§1.2 into `index.css`, wire `tailwind.config.ts` (status/chart colors, fontFamily, radius, keyframes `pulse-ring`/blink + `prefers-reduced-motion` guard). Vite proxy `/api` → `http://127.0.0.1:3000`, alias `@shared`.
13. Render a placeholder shell (header with logo SVG §4 + wordmark) to prove tokens/fonts load. Run `npm run build` in both workspaces — must compile clean.

## Todo list
- [x] Root workspaces + tsconfig base + gitignore + .env.example
- [x] `shared/src` types
- [x] Server deps + `config/env.ts`
- [x] Drizzle schema + migration + client + boot migrate
- [x] `scripts/setup-mediamtx.mjs` (download + verify + idempotent)
- [x] MediaMTX binary resolver + config generator + supervisor
- [x] ffmpeg/ffprobe binary resolution + boot verification
- [x] `utils/process-kill.ts` + PID registry + shutdown hooks
- [x] Fastify app factory + error handler + static/SPA + health/system routes
- [x] Vite + Tailwind + shadcn + design tokens + fonts + app shell
- [x] `npm run setup && npm run dev` verified on Windows; `npm run build` clean

## Success criteria
- `npm run setup` on a clean checkout produces a working `bin/mediamtx(.exe)`; re-run is a no-op.
- `npm run dev` → `curl localhost:3000/api/health` returns `mediamtx.running=true` and a real version string; MediaMTX log lines visible with `[mediamtx]` prefix.
- `rtsp://127.0.0.1:8554` accepts a manual ffmpeg publish (smoke test by hand).
- Ctrl-C → no `mediamtx.exe` in Task Manager (`tasklist | findstr mediamtx` empty).
- SPA at :5173 shows themed shell, correct fonts, `--background #090C12`.

## Risk assessment
| Risk | L×I | Mitigation |
|---|---|---|
| Pinned MediaMTX asset name/URL wrong for non-Windows platform | L×H | Windows asset spike-verified; matrix table + explicit error listing tried URL; `MEDIAMTX_PATH` escape hatch |
| Config key rejected by installed version | L×H | Minimal key set spike-verified on v1.20.0; still fail fast on <3s exit and print stderr |
| `ffmpeg-static` path wrong on Windows | L×M | `verifyBinaries()` at boot fails health check with actionable message |
| better-sqlite3 native build fails on Node 24 | L×H | Verify prebuild availability first; fallback documented: `npm rebuild better-sqlite3` |
| Port already in use (8554/9997/8889/3000) | M×M | EADDRINUSE mapped to actionable message naming the env var to change |

**Rollback:** phase is additive/greenfield — `git revert` of the phase commit; delete `bin/`, `data/`.

## Next steps
Phase 02 (video library) depends on `db/schema.ts`, `env.ts`, `media/ffmpeg-binaries.ts`.

# Codebase Summary — RTSP Camera Simulator

npm workspaces monorepo: `server/` (Fastify API), `web/` (React SPA), `shared/` (TS types, source-only, no build step — consumed via tsconfig/vite path aliases).

## `server/src/`

### `config/`
- `env.ts` — zod-validated env schema + derived paths (`dataDir`, `uploadsDir`, `dbPath`, `mediamtxConfigPath`, `binDir`). `REPO_ROOT` is resolved by walking up from `__dirname` for the `workspaces` package.json (works both under `tsx` in dev and the esbuild-bundled `dist/index.js` in prod/Docker).

### `db/`
- `schema.ts` — Drizzle tables: `videos`, `streams`, `stream_events`.
- `client.ts` — opens `better-sqlite3` + Drizzle (module-level singleton; creates `dataDir`/`uploadsDir` as an import side effect).
- `migrate.ts` / `migrate-cli.ts` — runs/CLI-wraps `server/drizzle/*.sql` migrations.

### `media/`
- `ffmpeg-binaries.ts` — resolves + verifies `ffmpeg`/`ffprobe` paths (env override → bundled `ffmpeg-static`/`ffprobe-static`); cached for process lifetime.
- `ffprobe-metadata.ts` — spawns `ffprobe`, parses JSON output into `VideoProbe`. Exports the pure `parseFrameRate()` (fraction-string → decimal fps).

### `mediamtx/`
- `binary-resolver.ts` — locates the native mediamtx binary (`MEDIAMTX_PATH` → `bin/` → `PATH`).
- `config-generator.ts` — pure `buildMediamtxConfig()` (native/managed mode YAML) + `writeMediamtxConfig()`.
- `control-api-client.ts` — typed fetch wrapper over the Control API v3 (`listPaths`, `addPath`/`getPathConfig`/`patchPath`/`deletePath`, `getGlobalConfig`/`patchGlobal`), 3s timeout, `MediamtxUnavailableError`/`MediamtxApiError`. Base URL: `127.0.0.1:MEDIAMTX_API_PORT` (managed) or `MEDIAMTX_API_URL` (unmanaged/Docker).
- `process-supervisor.ts` — spawns/supervises the native mediamtx child process, fail-fast on early-exit, capped auto-restart.
- `external-mediamtx-supervisor.ts` — unmanaged-mode stand-in: no spawn, just a boot-time Control API reachability retry loop + reachability tracked via the poller's `system` events.

### `streams/` (the core engine)
- `stream-validation.ts` — zod schemas (`createStreamSchema`/`patchStreamSchema`), `PATH_RE`, `assertCopyCompatible()`.
- `ffmpeg-args-builder.ts` — pure `buildFfmpegArgs()`; the single source of truth for ffmpeg CLI construction (copy/transcode × codec × audio × loop × scale).
- `ffmpeg-process-manager.ts` — spawns/tracks/stops ffmpeg per file stream; re-registers the MediaMTX path before every spawn attempt (self-heals after a MediaMTX restart wipes runtime paths). Exposes a test-only `setSpawnImplForTests` seam over the real `child_process.spawn` call.
- `ffmpeg-exit-handler.ts` — pure-ish exit/backoff decision logic, split out of the process manager to stay under the 200-line guideline.
- `stderr-classifier.ts` — pure `classifyStderrLine()` (error/warn/noise) for the event log.
- `stream-runtime-registry.ts` — in-memory `Map<streamId, RuntimeState>` + the pure `deriveStatus()`/`toRuntimeDto()`.
- `external-path-manager.ts` — register/unregister an external-publisher path on MediaMTX.
- `publish-auth-sync.ts` — pure `buildAuthInternalUsers()` (positive-enumeration allow-list, see `docs/system-architecture.md`) + `syncPublishAuth()` (reads DB, applies via one `patchGlobal`).
- `status-poller.ts` — 1s tick: merges MediaMTX `ready`/`readers`, diffs status, emits `stream-state`, tracks MediaMTX up/down, throttled self-heal for external paths lost on a MediaMTX restart.
- `stream-service.ts` — CRUD + DTO mapping (`toStreamDto`).
- `stream-actions.ts` — start/stop/restart + boot/post-recovery reconciliation.
- `stream-routes.ts` — `/api/streams*` Fastify routes.

### `events/`
- `event-bus.ts` — typed `EventEmitter` singleton (`stream-event`, `stream-state`, `system`, `natural-stop`).
- `stream-event-log.ts` — per-stream ring buffer (500) + DB persistence + prune.
- `sse-routes.ts` — `GET /api/events` (hijacked raw response, snapshot + live subscription + 15s heartbeat).

### `videos/`
- `video-service.ts` — CRUD + usage-count DTO mapping.
- `upload-handler.ts` — streams multipart upload to a temp file, probes it, promotes into `uploadsDir`, cleans up on any failure.
- `video-routes.ts` — `/api/videos*` Fastify routes.

### `system/`
- `system-routes.ts` — `/api/health` (liveness) and `/api/system` (ports/limits/hosts for the UI, no secrets).

### `whep/`
- `whep-proxy-plugin.ts` — optional (`WHEP_PROXY=1`) same-origin reverse proxy for MediaMTX's WHEP endpoint (signalling only).

### `utils/`
- `backoff.ts` — pure `nextDelayMs()`, `MAX_RETRIES`.
- `file-paths.ts` — upload path helpers, extension allowlist, tmp sweep.
- `http-errors.ts` — `AppError` (code/statusCode/details), mapped to JSON by `app.ts`'s error handler.
- `logger.ts` — minimal leveled console logger with `.child(prefix)`.
- `process-kill.ts` — PID registry + `killTree()` (Windows `taskkill /T /F`).

### Top level
- `app.ts` — builds the Fastify instance: error handler, multipart, route registration, prod-mode SPA static serving + SPA-fallback 404 handler.
- `index.ts` — boot sequence (dirs → migrations → binaries → MediaMTX managed/unmanaged branch → reconcile → poller → listen) + graceful shutdown.

## `server/tests/`
- `unit/` — pure-function tests (args builder, derive-status, backoff, ffprobe frame-rate parse, mediamtx config generator, stream validation, publish-auth allow-list, stderr classifier).
- `integration/` — `fastify.inject()` against a real app instance wired to a temp SQLite DB + a local `node:http` MediaMTX Control API stub (`helpers/mediamtx-stub-server.ts`); ffmpeg itself is replaced via a real-but-trivial spawned Node child (`helpers/fake-ffmpeg-spawn.ts`) — genuine OS process semantics, no `vi.mock`.
- `smoke/` — `SMOKE=1`-gated: boots the real pinned MediaMTX v1.20.0 binary and proves the publish-auth allow-list against it with real ffmpeg publish attempts.
- `helpers/` — `build-test-app.ts` (app + temp DB + stub wiring), `mediamtx-stub-server.ts`, `fake-ffmpeg-spawn.ts`, `vitest-setup-env.ts` (per-file temp `DATA_DIR` safety floor).
- `fixtures/` — `generate-fixture-video.mjs` (pretest hook: generates a real 2s H.264 mp4 + a non-video fixture via `ffmpeg-static`).

## `web/src/`

- `app.tsx` / `main.tsx` — router + React Query provider root.
- `routes/` — `dashboard-page.tsx` (stream grid), `library-page.tsx` (video table), `stream-detail-page.tsx` (preview + config + event log).
- `features/streams/` — stream card/grid, create/edit form (+ `stream-form-schema.ts`/`use-stream-form.ts`), source-type/mode/audio toggles, encoding fieldset, publish-URL panel, WHEP player (`whep-player.tsx`), status badge, event log, config summary/chips.
- `features/videos/` — upload dropzone, video table, delete-confirmation dialog.
- `components/ui/` — shadcn/ui-style primitives (button, dialog, select, dropdown, tooltip, etc.).
- `components/layout/` — app shell/header, brand logo, live (SSE-connected) indicator.
- `components/common/` — `empty-state.tsx`.
- `hooks/` — `use-streams.ts`/`use-videos.ts` (React Query CRUD), `use-sse-stream-state.ts` (SSE → query-cache sync), `use-stream-events.ts`, `use-system-info.ts`, `use-whep-url.ts`.
- `lib/` — `api-client.ts` (fetch wrapper), `sse-client.ts`, `whep-client.ts` (WHEP offer/answer + session teardown), `format.ts`, `slugify-path.ts`, `utils.ts` (`cn()`).

## `shared/src/`

- `stream-types.ts` — `StreamDto`, `RuntimeDto`, `CreateStreamInput`/`PatchStreamInput`, status/mode/codec unions.
- `sse-types.ts` — `SseMessage` discriminated union, `StreamEventPayload`.
- `video-types.ts` — `VideoDto`, `VideoProbe`.
- `api-types.ts` — `ApiErrorResponse`, `HealthResponse`, `SystemInfoResponse`.

## Root

- `Dockerfile` — multi-stage build (deps → build → prod-deps → runtime, `node:24-slim`/glibc for `better-sqlite3`/`ffmpeg-static` compatibility).
- `docker-compose.yml` — `mediamtx` (pinned `bluenviron/mediamtx:1.20.0`) + `app` services.
- `docker/mediamtx.yml` — container-mode MediaMTX config (differs from the native generated config: API binds all interfaces internally, not published to host; bootstrap `authInternalUsers` avoids a loopback-only 401 deadlock).
- `scripts/setup-mediamtx.mjs` — downloads the pinned native mediamtx binary into `bin/`.

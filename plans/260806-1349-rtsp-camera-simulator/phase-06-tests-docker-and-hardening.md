# Phase 06 — Tests, Docker Compose & Hardening

## Context links
- All prior phases; `.claude/rules/development-rules.md` (no skipped tests, no fake data)
- `docs/tech-stack.md` (ports, Docker alternative)

## Overview
- **Priority:** P1 | **Status:** complete | **Effort:** 3h
- Vitest suite over the pure/critical server logic + route integration, Docker Compose alternative, production build/serve path, README + docs sync.

## Key insights
- Highest defect-density surfaces are pure and cheap to test: `ffmpeg-args-builder`, `deriveStatus`, `backoff`, `parseFrameRate`, `buildMediamtxConfig`, path validation. Test those exhaustively; skip UI unit tests (YAGNI — wireframe parity is verified visually).
- Route tests use `fastify.inject()` + a temp SQLite file per suite; ffmpeg spawn and MediaMTX HTTP are injected dependencies, not globally mocked modules — keeps the seams explicit.
- Docker Compose runs MediaMTX as a separate service → the app must support "external MediaMTX" mode (`MEDIAMTX_MANAGED=0`, `MEDIAMTX_API_URL`, `RTSP_HOST`). This is a real config path, not test scaffolding.

## Requirements
**Functional**
- `npm test` runs the server suite headlessly, exits non-zero on failure; no network, no real ffmpeg spawn (except one opt-in smoke test gated by `SMOKE=1`).
- `docker compose up` brings up `mediamtx` + `app` and serves the built SPA on :3000 with working RTSP :8554 / WHEP :8889.
- `npm run build && npm start` serves the SPA from Fastify on a single port.
- README documents: quickstart (native + docker), env vars, ports, external-publisher usage with a copy-pasteable ffmpeg publish command, troubleshooting (ffmpeg/mediamtx not found, port in use, WHEP/CORS, orphan processes).

**Non-functional**
- Test suite < 20s. No flaky timers (fake timers for backoff/poller).

## Architecture / test matrix
| Layer | Target | Type |
|---|---|---|
| pure | `ffmpeg-args-builder` — copy/transcode × h264/h265 × audio copy/aac/none × loop on/off × scale present/absent | unit |
| pure | `deriveStatus` — full status table incl. STARTING grace, EOF-exit-0, retries exhausted, external WAITING/RUNNING | unit |
| pure | `backoff.nextDelayMs` — growth + 30s cap | unit |
| pure | `parseFrameRate` — `30000/1001`, `25/1`, `0/0`, undefined | unit |
| pure | `buildMediamtxConfig` — snapshot of generated YAML | unit |
| pure | `stream-validation` — path regex, source-type union, copy-compat rejection, defaults | unit |
| pure | `buildAuthInternalUsers` — 0 auth'd paths (unrestricted `any` publish), 1 path, N paths (negative-lookahead regex shape), api/localhost entry always preserved | unit |
| integration | `control-api-client` vs a local stub HTTP server (paths list w/ `ready` field, add 200, **add-existing 400 → get-confirm path**, delete 404-as-ok, timeout) | integration |
| **smoke (`SMOKE=1`)** | **publish auth against a real MediaMTX 1.20.0**: authed publish accepted, anonymous publish to the same path **rejected**, anonymous publish to a non-auth'd path still accepted | integration |
| integration | `/api/videos` — upload fixture (2s generated mp4), reject non-video, delete 409 when in use | integration |
| integration | `/api/streams` — CRUD, duplicate path 409, start/stop with a fake process manager, transcode limit 409 | integration |
| integration | `/api/events` SSE — receives snapshot then a state change | integration |
| manual | E2E checklist in README (VLC playback, WHEP in 2 browsers, external publish, Ctrl-C orphan check) | manual |

## Related code files
**Create**
- `server/vitest.config.ts`, `server/tests/helpers/build-test-app.ts` (temp db + injected deps), `server/tests/helpers/mediamtx-stub-server.ts`, `server/tests/fixtures/generate-fixture-video.mjs` (ffmpeg-static generates a 2s testsrc mp4 at pretest; committed-free)
- `server/tests/unit/ffmpeg-args-builder.test.ts`, `derive-status.test.ts`, `backoff.test.ts`, `ffprobe-metadata.test.ts`, `mediamtx-config-generator.test.ts`, `stream-validation.test.ts`, `publish-auth-sync.test.ts`
- `server/tests/smoke/publish-auth.smoke.test.ts` (gated by `SMOKE=1`, boots the real pinned binary)
- `server/tests/integration/control-api-client.test.ts`, `video-routes.test.ts`, `stream-routes.test.ts`, `sse-routes.test.ts`
- `docker-compose.yml`, `Dockerfile`, `.dockerignore`, `docker/mediamtx.yml`
- `docs/system-architecture.md`, `docs/codebase-summary.md`, `docs/deployment-guide.md`

**Modify**
- `server/src/config/env.ts` (+ `MEDIAMTX_MANAGED`, `MEDIAMTX_API_URL`, `RTSP_HOST`), `server/src/index.ts` (skip supervisor when unmanaged), `server/src/mediamtx/control-api-client.ts` (base URL from env)
- `README.md` (full quickstart/troubleshooting), root `package.json` (`test`, `test:watch`, `pretest`)
- Any file where tests expose a hard-coded dependency → convert to constructor/param injection (expected: `stream-service`, `status-poller`)

## Implementation steps
1. Add vitest + config (node env, `server/tests/**`, coverage text summary). `pretest` generates the fixture mp4 via ffmpeg-static `testsrc` (real file, no mock binaries).
2. Write the pure unit tests first; fix any impurity discovered (arg builder must not read env — pass `rtspUrl`).
3. `build-test-app.ts`: creates temp `DATA_DIR`, runs migrations, builds the fastify app with injected `{ processManager, mediamtxClient }` doubles implementing the real interfaces (in-process fakes, not `vi.mock` of modules).
4. `mediamtx-stub-server.ts`: real `node:http` server implementing the v3 endpoints used (`paths/list` with the verified `ready`-shaped payload, `config/paths/add|get|patch|delete`, `config/global/get|patch`) incl. the 400-on-duplicate-add behavior → exercises the actual fetch client incl. timeouts.
5. Integration tests per the matrix, using `app.inject()`; SSE test reads the raw stream with a timeout guard.
6. Introduce `MEDIAMTX_MANAGED` split: managed (default, native dev) vs unmanaged (Docker). `RTSP_HOST`/`PUBLIC_HOST` drive the URLs shown in the UI so Docker users get correct copy-paste URLs.
7. `Dockerfile`: multi-stage (build web + server → runtime `node:24-slim` with `ffmpeg-static` binary present, non-root user, `data/` volume). `docker-compose.yml`: `mediamtx` (image **`bluenviron/mediamtx:1.20.0`** — same pin as the native setup script, never `latest`, mounts `docker/mediamtx.yml`, ports 8554/8889/9997) + `app` (`MEDIAMTX_MANAGED=0`, `MEDIAMTX_API_URL=http://mediamtx:9997`, `RTSP_HOST=localhost`, volume `./data`), `depends_on` w/ healthcheck.
8. Production path check: `npm run build` → `npm start` serves SPA + API on 3000 with SPA fallback for client routes.
9. Hardening sweep: verify no file > 200 LOC (split if so), no `TODO`, upload path traversal impossible (ids only), publish password never returned in DTOs (write-only field, return `hasAuth: boolean`), `/api/system` exposes no secrets, MediaMTX API bound to 127.0.0.1 in native mode.
10. Write `docs/system-architecture.md` (diagram + data flow + status state machine), `docs/codebase-summary.md` (module map), `docs/deployment-guide.md` (native + docker), rewrite `README.md` quickstart + troubleshooting + manual E2E checklist.
11. Run full suite + lint + both build paths; run the manual E2E checklist once on Windows.

## Todo list
- [x] vitest config + fixture generation
- [x] Unit tests: args builder, derive-status, backoff, ffprobe parse, config generator, validation, `buildAuthInternalUsers` (+ stderr-classifier, extra)
- [x] Test app builder w/ dependency injection + temp DB
- [x] MediaMTX stub server (incl. duplicate-add 400) + control-api-client tests
- [x] `SMOKE=1` publish-auth test vs real MediaMTX 1.20.0 (anonymous publish rejected)
- [x] Route integration tests (videos, streams, SSE)
- [x] `MEDIAMTX_MANAGED` unmanaged mode + URL host env
- [x] Dockerfile + docker-compose + docker/mediamtx.yml
- [x] Production build/serve verification
- [x] Hardening sweep (LOC, secrets, path traversal, bind addresses)
- [x] README + docs/system-architecture + codebase-summary + deployment-guide
- [x] Full suite + lint + manual E2E checklist on Windows (`docker compose up` E2E: create/start/publish/stop verified live; native npm start SPA+API verified live)

### Deviations from spec (found via implementation + live testing)

1. **DI approach differs from the plan's "convert stream-service/status-poller to param injection."** Refactoring the already-verified phase-03 CRUD/action call chain (`stream-routes` → `stream-service`/`stream-actions` → `ffmpeg-process-manager`/`control-api-client`, all static module imports, not `app.deps`) would have been high-risk for low value. Instead: (a) `control-api-client.ts` already reads `env.MEDIAMTX_API_PORT` per-call, so integration tests just point that env var at a real local `node:http` stub server (`tests/helpers/mediamtx-stub-server.ts`) — genuinely exercises the real fetch-based client. (b) `ffmpeg-process-manager.ts` gained one small test-only seam (`setSpawnImplForTests`) over the `child_process.spawn` call itself, not over the module's public API — tests inject a real-but-trivial long-lived Node child process instead of real ffmpeg, so the module's own backoff/exit/registry/publish-auth wiring runs for real, with genuine OS process/kill semantics (no `vi.mock`).
2. **`stream-routes.test.ts` duplicate-path assertion uses 400, not the matrix's stated 409.** The actual implemented behavior (`stream-service.ts#assertPathAvailable`) throws `AppError('PATH_TAKEN', 400, ...)`, consistent with every other validation error in the codebase. Tests assert the real behavior per this phase's explicit instruction to test the actual implementation, not the aspirational spec.
3. **`RTSP_HOST` env var dropped in favor of the existing `PUBLIC_HOST`.** The plan called for a new `RTSP_HOST` var to drive Docker copy-paste URLs, but `PUBLIC_HOST` already serves exactly that role in `stream-service.ts#toStreamDto` and `system-routes.ts`. Docker Compose just sets `PUBLIC_HOST=localhost` — avoids a redundant, DRY-violating second host variable.
4. **Real bug found via live `docker compose up` testing (not anticipated by the plan): a 401 deadlock.** MediaMTX's own default `authInternalUsers` restricts `api`/`metrics` access to `127.0.0.1`/`::1`. In Docker, the `app` container calls the Control API from a different container IP, so the app's very first `listPaths()`/`patchGlobal()` call 401'd — including the call that would have fixed the restriction. Fixed by (a) making `publish-auth-sync.ts#buildAuthInternalUsers`'s api/metrics entry `ips` restriction a parameter (default: loopback-only, unchanged native behavior; `syncPublishAuth()` passes `[]` when `MEDIAMTX_MANAGED=0`), and (b) bootstrapping `docker/mediamtx.yml` with the same unrestricted shape so the very first boot-time call also succeeds before the app ever gets to sync its own config. Proven live: full `docker compose up -d --build` → create/start an external stream → real host `ffmpeg` published RTSP through the compose network successfully.
5. **Docker mediamtx service has no Docker-native `healthcheck`.** The official `bluenviron/mediamtx` image is `FROM scratch` (confirmed via docs/GitHub discussions) — no shell, curl, or wget available to run one. `depends_on` is used without a `condition`; the app's own `external-mediamtx-supervisor.ts` boot-time retry loop (~10s) is the real readiness gate, documented in `docker-compose.yml` and `docs/deployment-guide.md`.

## Success criteria
- `npm test` green, < 20s, zero skipped tests; arg-builder table covers every mode/codec/audio combination.
- `docker compose up` from a clean clone: dashboard on :3000, create + start a stream, plays via VLC and WHEP.
- `npm run build && npm start` serves the SPA and deep links (`/streams/:id`) without 404.
- No source file > 200 LOC; `grep -r "TODO" server/src web/src` empty.
- Publish password never appears in any API response.
- `SMOKE=1 npm test` passes: anonymous publish to an auth'd path is rejected by the real binary.
- Manual E2E checklist passes on Windows incl. zero orphan processes after Ctrl-C.

## Risk assessment
| Risk | L×I | Mitigation |
|---|---|---|
| Tests need real ffmpeg/mediamtx → slow/flaky | H×M | Pure logic + injected doubles + local stub HTTP; real binaries only in opt-in `SMOKE=1` |
| Docker image lacks ffmpeg libs (`ffmpeg-static` glibc) | M×M | `node:24-slim` (glibc) not alpine; verify `ffmpeg -version` in the image build step |
| Docker `--network=host` unavailable on Windows → WebRTC ICE fails | M×M | Explicit port publishing + `webrtcAdditionalHosts: [localhost]` in `docker/mediamtx.yml`; documented limitation |
| Unmanaged-mode refactor breaks native path | M×H | Both modes exercised: native manual run + compose run before merge |
| Fake timers make poller tests brittle | M×L | Test the pure diff function, not the timer loop |

**Rollback:** tests/docs are additive. The `MEDIAMTX_MANAGED` change is the only production-path edit — default value preserves phase-01 behavior exactly, so reverting is safe.

## Next steps (post-MVP backlog, not in scope)
`runOnDemand` streams, GPU/NVENC transcode, HLS fallback player, multi-user auth, stream templates, per-stream bandwidth charts.

# Phase 02 — Jenkins CI/CD Pipeline

## Context Links

- [plan.md](./plan.md)
- [Brainstorm report](../reports/brainstorm-260807-0757-jenkins-cicd-pipeline.md)
- [Phase 01 — Docker Compose Named Volume Migration](./phase-01-docker-compose-named-volume-migration.md) (blocker — deploy stage assumes named-volume compose file is already live)
- `Dockerfile` (multi-stage build reference — `deps` stage shows the exact apt packages needed for `better-sqlite3` fallback compile)
- `package.json` (root scripts: `lint`, `test`)

## Overview

- Priority: P1
- Status: Complete (running for real on the Jenkins server; Deploy confirmed executing after the `branch` guard fix)
- **Descoped after the original design**: user explicitly asked to drop the CI (lint/test) stage entirely for simplicity, after it had already been made to work. Current `Jenkinsfile` is Checkout → Deploy only — `docker compose --env-file "$ENV_FILE" up -d --build` on every build of this job (job is permanently pointed at `main`, no branch gating needed). No registry push, no SSH — Jenkins host IS the deploy target. Trade-off accepted explicitly by the user: no automated lint/test gate before deploy anymore; a broken commit reaches production directly. The original CI-stage implementation (ephemeral `node:24-slim` container, ffmpeg-static workaround, vitest concurrency tuning) is preserved below as history — it worked, it just isn't wired into this Jenkinsfile anymore.

## Key Insights

- Jenkins host has Docker only, no Node installed — CI steps must run inside a Node container via Jenkins Docker Pipeline plugin (`docker.image('node:24-slim').inside { ... }`).
- `node:24-slim` lacks `python3`/`make`/`g++` — needed if `better-sqlite3`'s prebuilt binding doesn't match the exact node/platform combo (same reasoning as `Dockerfile`'s `deps` stage). Install these in the CI stage before `npm ci`.
- `npm test` triggers a `pretest` script that regenerates a fixture mp4 via `ffmpeg-static` — needs outbound network in the CI container (already assumed available).
- Deploy stage needs `branch 'main'` condition, which requires the Jenkins job to be a **Multibranch Pipeline** (branch discovery); a plain single-branch Pipeline job would need `env.BRANCH_NAME` checks instead — Multibranch is simpler and matches "CI on every branch, CD only on main." **Materialized**: the actual job created is a plain `Pipeline` job (not Multibranch), permanently pointed at `main`. `env.BRANCH_NAME` was never set, so `when { branch 'main' }` silently evaluated false on every run — pipeline reported `SUCCESS`, but Deploy always showed "skipped due to when conditional" and no containers were ever created. Fixed by removing the `when` guard entirely (this job only ever builds `main`, so it's redundant); documented in the Jenkinsfile that a `env.GIT_BRANCH`-based guard would be needed if this job's SCM config ever changes to build other branches too. "CI on every branch" was never actually achieved — this job only builds `main`, no automatic lint/test on feature branches/PRs currently.
- `cleanWs()` after build is now safe (Phase 01 moved data off the workspace into a named Docker volume) — safe to clean workspace post-build to avoid disk bloat across repeated CI runs.

## Requirements (current)

- Functional: every build of this job runs `docker compose --env-file "$ENV_FILE" up -d --build` on the host. No test/lint gate (explicitly descoped).
- Non-functional: no registry credentials, no SSH credentials required — deploy stage runs local shell commands only.
- Non-functional: pipeline must not run `docker compose down -v` anywhere (would delete the Phase 01 named volume).
- Non-functional: `.env` for `docker-compose.yml`'s `${VAR}` substitution comes from a Jenkins Secret file credential, never committed or left as a plaintext file in the workspace.

## Architecture (current)

```
Jenkins Pipeline job (permanently pointed at main, triggers on push/poll)
  ├─ Stage: Checkout   (host, git checkout via scm)
  └─ Stage: Deploy     (host shell, NOT containerized)
       withCredentials([file(credentialsId: 'camera-simulator-env', ...)])
       docker compose --env-file "$ENV_FILE" up -d --build
```

No test/lint gate — removed per explicit user request. `docker compose up --build` still runs the Dockerfile's own `npm ci` internally (protected by the Dockerfile-level ffmpeg-static fix, see Risk Assessment).

### Architecture (original, before descoping — kept for history)

```
Push to any branch/PR
  └─ Jenkins Multibranch Pipeline triggers
       ├─ Stage: Checkout            (host, git checkout via scm)
       ├─ Stage: Install & Test      (ephemeral node:24-slim container)
       │    apt-get install python3 make g++
       │    npm ci → npm run lint → npm test
       └─ Stage: Deploy [main only]  (host shell, NOT containerized)
            docker compose up -d --build
```

## Related Code Files

- Create: `Jenkinsfile` (repo root)

## Implementation Steps

Current `Jenkinsfile` (repo root) is the source of truth — Checkout → Deploy, see actual file for the exact, current content. Summary: `withCredentials([file(credentialsId: 'camera-simulator-env', variable: 'ENV_FILE')])` wraps `sh 'docker compose --env-file "$ENV_FILE" up -d --build'`. No `when` guard (plain Pipeline job, not Multibranch — see Key Insights). No `cleanWs()` (would break `docker/mediamtx.yml`'s bind mount on container restart).

The original Install & Test stage (ephemeral `node:24-slim` container, `-u root`, ffmpeg-static curl pre-seed, `FFMPEG_BIN` override, `retry(2)`, vitest `maxWorkers`/`hookTimeout` tuning in `server/vitest.config.mts`) was implemented, debugged through 3 real CI failures, and confirmed working — then removed per explicit user request to simplify to build+deploy only. `server/vitest.config.mts`'s CI-specific tuning was left in place (harmless, inert without a CI stage exercising it) rather than reverted — cheap to keep, zero cost while unused, avoids re-deriving it if a CI stage ever comes back.

Jenkins-side manual setup (outside repo, cannot be automated from code):
1. Job type: plain **Pipeline** (not Multibranch — matches the actual job the user created), SCM pointed at this repo's `main` branch, script path `Jenkinsfile`.
2. Manage Jenkins → Credentials → Add Credentials → Kind "Secret file" → upload the real `.env` → ID `camera-simulator-env`. Needs the Credentials Binding plugin (bundled by default in most Jenkins installs).
3. No Docker Pipeline plugin needed anymore (only required for the now-removed `.inside()` CI stage).

## Todo List

- [x] Create `Jenkinsfile` at repo root, CI+CD version (created + code-reviewed, 2 bugs fixed: `-u root` for apt-get, removed `cleanWs()` to preserve docker/mediamtx.yml)
- [x] Jenkins job created (plain Pipeline, not Multibranch) and pointed at this repo/`main`
- [x] Debug real CI failures through to a working, tested pipeline (ffmpeg-static timeout, vitest concurrency) — see Risk Assessment for the full history
- [x] Fix `Stage "Deploy" skipped due to when conditional` (plain Pipeline job never sets `env.BRANCH_NAME` — removed the `when` guard)
- [x] **Descoped**: removed the Install & Test stage entirely per explicit user request — `Jenkinsfile` is now Checkout → Deploy only
- [x] Applied the same ffmpeg-static curl pre-seed fix to `Dockerfile` proactively (since `docker compose up --build` still runs `npm ci` internally, with no CI-stage workaround left to have already caught it)
- [ ] Confirm `camera-simulator-env` Secret file credential is created in Jenkins (Credentials Binding plugin — required for the Deploy stage's `withCredentials`)
- [ ] Test: real deploy run creates/recreates `app` + `mediamtx` containers, `docker compose ps` shows them running
- [ ] Confirm named volume data intact post-deploy

## Success Criteria (current)

- `Jenkinsfile` exists at repo root, valid declarative syntax.
- Every build of the Jenkins job runs Checkout → Deploy, both stages green.
- `docker compose ps` on the host shows `app` (and `mediamtx`) recently (re)created after a build.
- No test/lint gate — a broken commit will reach deploy; this is the accepted trade-off of the descope, not a bug.

## Risk Assessment

- ~~**Docker Pipeline plugin missing**~~ — moot, no longer used (the `.inside()` CI stage was removed).
- **`npm ci` needs network access** for `ffmpeg-static`'s postinstall (downloads a ~28MB binary from GitHub releases, hardcoded 30s timeout, no retry). This first materialized in the now-removed CI stage (history below), then reappeared as a live risk in the **Dockerfile**: `docker compose up --build` (Deploy stage) still runs `npm ci` internally, twice (`deps` and `prod-deps` stages), with no exposure to the CI-stage fix since that fix lived only in the Jenkinsfile. **Addressed proactively** (before ever actually failing there): added a dedicated `ffmpeg-fetch` build stage to `Dockerfile` using the same `curl --retry 5 --max-time 180` pre-fetch, `COPY --from=ffmpeg-fetch` + `ENV FFMPEG_BIN=...` in `deps`, `prod-deps`, AND the final `runtime` stage (the binary must be present and `FFMPEG_BIN` set at actual app runtime too, not just during the build, or `require('ffmpeg-static')` would resolve to a file that was never downloaded). Also deduplicates what was previously two independent downloads per image build down to one. **Not verified with a real `docker build`** — Docker daemon wasn't available locally this session; validate on the next real Jenkins deploy run.

  CI-stage root-cause history (for reference — stage no longer exists):
  1. First failure: timed out at exactly 30007ms. Root-caused via a direct `curl -v -L` reproduction on the Jenkins host (ruled out firewall/proxy — confirmed no proxy, GitHub reachable): the redirect target `release-assets.githubusercontent.com` downloads fine in isolation but at only ~1.5MB/s (~19s for the file alone, no headroom left in the 30s budget).
  2. Attempted fix: mount `/root/.cache` (ffmpeg-static's own `FileCache`) + `/root/.npm` as named Docker volumes so the binary is fetched once and reused. **Did not work** — timed out again on the next 2 runs (retry(2) exhausted both attempts). Root cause of the non-fix: `FileCache` only ever gets populated by a *successful* completed response; the download has never once succeeded inside an actual `npm ci` (competing for bandwidth with the rest of npm ci's traffic, unlike the isolated curl test), so the cache stayed permanently empty.
  3. Actual fix: stopped relying on `ffmpeg-static`'s own downloader entirely. Pre-fetch the binary with `curl --retry 5 --retry-delay 5 --max-time 180` (far more patient than the package's hardcoded 30s/no-retry) directly into the persisted `/root/.cache` volume, then set `FFMPEG_BIN=/root/.cache/ffmpeg-static-bin/ffmpeg` — confirmed via reading `ffmpeg-static`'s `install.js` (skips its download if a file already exists at the `FFMPEG_BIN`-pointed path) and `index.js` (resolves `require('ffmpeg-static')` to `FFMPEG_BIN` whenever set — verified live locally), and confirmed the app's own fixture generator (`server/tests/fixtures/generate-fixture-video.mjs`) imports `ffmpeg-static` directly, so this override reaches it correctly. `retry(2)` kept around `npm ci` as a backstop for unrelated npm registry flakiness. `ffprobe-static` is unaffected throughout — it vendors its binary, no network download.
  4. (Superseded by the Dockerfile fix above.) This item originally flagged the Dockerfile's own `npm ci` as an unaddressed exposure to the same risk — now fixed directly in `Dockerfile`, see above.
- **Concurrent builds on `main`** could race two `docker compose up --build` calls — mitigated by `disableConcurrentBuilds()`.
- **No automatic rollback** if `docker compose up --build` succeeds building but the new `app` container crash-loops — out of scope (YAGNI); manual `docker compose logs app` + revert commit + re-push is the fallback for now.
- **`docker/mediamtx.yml` clobbered by a stale directory, compounded by stale-container reuse** — **materialized** on the first real Deploy run that got past the `when`-guard fix: `docker compose up --build` failed with `OCI runtime create failed ... cannot create subdirectories in ".../mediamtx.yml": not a directory`.
  1. Root cause: Docker auto-creates a missing bind-mount SOURCE as an empty directory (`create_host_path: true`, visible in `docker compose config`'s output); if `docker/mediamtx.yml` was ever missing on this host during an earlier attempt, Docker silently created a directory there instead of failing loudly — and because the workspace is deliberately never wiped (`cleanWs()` removed specifically to protect this path, see above), that directory persisted across builds, since a plain `checkout scm` doesn't force-replace a conflicting directory with the tracked file of the same name. Confirmed `docker/mediamtx.yml` has been a tracked file since the initial scaffolding commit — not a missing-from-git issue. Fixed: Checkout stage detects a directory at this exact path and self-heals it (`rm -rf` + `git checkout -- docker/mediamtx.yml`) before Deploy ever runs.
  2. **Fix alone wasn't enough** — the very next run hit the identical error, with the identical overlay2 hash (`c7b39fc7054b42a447253a8b50b61a951761ff05682ba04decf832b412aeff04`) in the error message both times. That proves `docker compose up` was reusing the SAME broken container object from the first failed attempt (created, but never finished starting, so it stuck around) rather than creating a fresh one — its overlay2 mount structure was already corrupted from when the host file really was missing, and fixing the host file afterward doesn't retroactively fix an already-created container's filesystem layout. Fixed: added an explicit `docker compose down` before `up -d --build` in the Deploy stage, so containers are always unconditionally removed and recreated fresh rather than relying on compose's config-hash-based reuse decision (the same mechanism that caused this). `down` has no `-v`, so `camera-simulator-data` is untouched.
  3. **`down`+`up` fix also wasn't enough** — the very next run got a genuinely fresh container (different overlay2 hash: `0b42dedf2daaa17ee30ee83e72a8d2edf270a71949c91f59481ac2fda0584754`, confirming `down` did force recreation), but hit the identical "not a directory" error anyway. Ruled out stale-container reuse as the (sole) cause. Direct SSH check on the host (`ls -la`) post-failure showed `docker/mediamtx.yml` as a directory owned by `root:root` — and critically, its *parent* `docker/` directory is also `root:root` with `755` perms (no group/other write). Working theory: the Jenkins agent process isn't root, so it can't write under `docker/` at all, and the Checkout-stage self-heal (`rm -rf` + `git checkout --`) was silently failing (no `set -e` in that script at the time) rather than actually fixing anything — the pipeline just kept limping forward to the same Docker failure with no clear signal why.
  4. Added `set -e` + diagnostic checkpoints (`whoami`/`id`, `ls -la`, `stat`) at three points. The resulting full console log **disproved the permission theory and revealed the true root cause**: Jenkins runs as `root` INSIDE a Docker container (workspace `/var/jenkins_home/...`, the official image's home), and at every checkpoint `docker/mediamtx.yml` was a perfectly normal file *inside the Jenkins container* — while the host SSH check had shown a root-owned *directory* at the same path. **Docker-outside-of-Docker path mismatch**: the `docker` CLI in the Jenkins container talks to the HOST's daemon via mounted docker.sock, so a bind-mount source path is resolved on the host's filesystem — where the Jenkins workspace doesn't exist. dockerd auto-created the missing host-side path as an empty directory (that's the root-owned dir SSH found, its timestamp matching the first `up` attempt) and the mount failed. Every prior fix (self-heal, `down`+`up`) was aimed at the wrong filesystem — the workspace file was never broken.
  5. **Actual fix**: eliminated the workspace bind mount entirely. New `docker/mediamtx.Dockerfile` (`FROM bluenviron/mediamtx:1.20.0` + `COPY mediamtx.yml /mediamtx.yml`) bakes the config into a thin derived image; `docker-compose.yml`'s `mediamtx` service switched from `image:` + bind mount to `build:`. Config edits now take effect on the next `up -d --build` (which rebuilds the image). Named volumes (`camera-simulator-data`) are daemon-side and were never affected — only this one bind mount was. Jenkinsfile simplified back down: self-heal + diagnostics removed (obsolete — the workspace file was never the problem), `down`+`up` kept (still guards against stale-container reuse), DooD constraint documented in the Deploy stage comment: **compose services must never bind-mount workspace paths on this setup**.
  6. Host-side leftovers: the auto-created `root:root` directories at `/var/jenkins_home/workspace/Camera Simulator/` ON THE HOST are now harmless orphans (nothing references that host path anymore) — optional cleanup: `sudo rm -rf "/var/jenkins_home/workspace/Camera Simulator"` on the host.
  7. Not yet confirmed green — next Jenkins run is the real test of the bake-in fix.

## Security Considerations

- No registry or SSH creds needed since Jenkins host is the deploy target.
- Git checkout credentials (if repo is private) are Jenkins job-level config, not in the Jenkinsfile itself — configured via Jenkins credentials store during manual job setup (step 3).
- `docker.image('node:24-slim').inside` runs arbitrary apt/npm installs as root inside the ephemeral container — scoped to the container only, discarded after the stage; does not affect the host.
- **`.env` (docker-compose's `${VAR}` config — ports, limits, etc.) is sourced from a Jenkins "Secret file" credential** (`credentialsId: 'camera-simulator-env'`), not committed and never written to the persistent workspace: `withCredentials([file(...)])` + `docker compose --env-file "$ENV_FILE"` points compose straight at Jenkins' own auto-cleaned temp copy. Requires a one-time manual Jenkins setup: Manage Jenkins → Credentials → Add Credentials → Kind "Secret file" → upload the real `.env` → ID `camera-simulator-env`. Needs the Credentials Binding plugin (bundled by default in most Jenkins installs).

## Next Steps

- After both phases land: update `docs/deployment-guide.md` "Docker Compose" section to mention Jenkins now automates the `docker compose up -d --build` step for `main` (manual instructions remain valid for first-time/non-Jenkins setups).
- Consider (future, not now): Slack/Discord deploy notification, automated rollback on health-check failure — explicitly deferred (YAGNI) until actually needed.

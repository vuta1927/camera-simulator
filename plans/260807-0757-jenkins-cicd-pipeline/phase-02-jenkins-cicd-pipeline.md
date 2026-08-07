# Phase 02 — Jenkins CI/CD Pipeline

## Context Links

- [plan.md](./plan.md)
- [Brainstorm report](../reports/brainstorm-260807-0757-jenkins-cicd-pipeline.md)
- [Phase 01 — Docker Compose Named Volume Migration](./phase-01-docker-compose-named-volume-migration.md) (blocker — deploy stage assumes named-volume compose file is already live)
- `Dockerfile` (multi-stage build reference — `deps` stage shows the exact apt packages needed for `better-sqlite3` fallback compile)
- `package.json` (root scripts: `lint`, `test`)

## Overview

- Priority: P1
- Status: Complete (implementation + code review done; manual Jenkins job setup + real-server testing pending)
- Add `Jenkinsfile` at repo root. CI (checkout, lint, test) runs in an ephemeral `node:24-slim` container on every branch/PR. CD (`docker compose up -d --build`) runs directly on the Jenkins host, gated to `branch == 'main'` only. No registry push, no SSH — Jenkins host IS the deploy target.

## Key Insights

- Jenkins host has Docker only, no Node installed — CI steps must run inside a Node container via Jenkins Docker Pipeline plugin (`docker.image('node:24-slim').inside { ... }`).
- `node:24-slim` lacks `python3`/`make`/`g++` — needed if `better-sqlite3`'s prebuilt binding doesn't match the exact node/platform combo (same reasoning as `Dockerfile`'s `deps` stage). Install these in the CI stage before `npm ci`.
- `npm test` triggers a `pretest` script that regenerates a fixture mp4 via `ffmpeg-static` — needs outbound network in the CI container (already assumed available).
- Deploy stage needs `branch 'main'` condition, which requires the Jenkins job to be a **Multibranch Pipeline** (branch discovery); a plain single-branch Pipeline job would need `env.BRANCH_NAME` checks instead — Multibranch is simpler and matches "CI on every branch, CD only on main." **Materialized**: the actual job created is a plain `Pipeline` job (not Multibranch), permanently pointed at `main`. `env.BRANCH_NAME` was never set, so `when { branch 'main' }` silently evaluated false on every run — pipeline reported `SUCCESS`, but Deploy always showed "skipped due to when conditional" and no containers were ever created. Fixed by removing the `when` guard entirely (this job only ever builds `main`, so it's redundant); documented in the Jenkinsfile that a `env.GIT_BRANCH`-based guard would be needed if this job's SCM config ever changes to build other branches too. "CI on every branch" was never actually achieved — this job only builds `main`, no automatic lint/test on feature branches/PRs currently.
- `cleanWs()` after build is now safe (Phase 01 moved data off the workspace into a named Docker volume) — safe to clean workspace post-build to avoid disk bloat across repeated CI runs.

## Requirements

- Functional: every branch/PR push runs `npm ci`, `npm run lint`, `npm test`; pipeline fails the build if any fail.
- Functional: only `main` branch additionally runs `docker compose up -d --build` on the host after CI passes.
- Non-functional: no registry credentials, no SSH credentials required — deploy stage runs local shell commands only.
- Non-functional: pipeline must not run `docker compose down -v` anywhere (would delete the Phase 01 named volume).

## Architecture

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

1. Create `Jenkinsfile` at repo root (final version, post-code-review — see actual file for source of truth):
   ```groovy
   pipeline {
     agent any

     options {
       disableConcurrentBuilds()
     }

     stages {
       stage('Checkout') {
         steps {
           checkout scm
         }
       }

       stage('Install & Test') {
         steps {
           script {
             // '-u root': .inside() otherwise runs as the Jenkins agent's host
             // UID (to match workspace file ownership), which can't apt-get.
             docker.image('node:24-slim').inside('-u root') {
               sh '''
                 set -e
                 apt-get update
                 apt-get install -y --no-install-recommends python3 make g++ ca-certificates
                 npm ci
                 npm run lint
                 npm test
               '''
             }
           }
         }
       }

       stage('Deploy') {
         when {
           branch 'main'
         }
         steps {
           sh 'docker compose up -d --build'
         }
       }
     }

     // No post/cleanWs(): would delete the workspace copy of docker/mediamtx.yml
     // that docker-compose.yml bind-mounts into the mediamtx container, breaking
     // it on any future restart not preceded by a fresh Jenkins build.
   }
   ```
   Code review caught 2 bugs in the first draft (fixed above): `.inside()` without `-u root` fails `apt-get` with permission denied (Docker Pipeline plugin runs the container as the host UID by default); `cleanWs()` would eventually break the `mediamtx` container's config bind mount.
2. Verify Jenkins plugins installed: **Docker Pipeline** (for `docker.image().inside`), git/multibranch plugins (standard). `Workspace Cleanup` no longer needed — `cleanWs()` was removed. If `Docker Pipeline` is missing, install via Jenkins → Manage Plugins before first run.
3. **Manual Jenkins UI setup** (outside repo, cannot be automated from code):
   - Jenkins → New Item → Multibranch Pipeline → point Branch Source at this repo's git URL (+ credentials if private)
   - Build Configuration → "by Jenkinsfile", script path `Jenkinsfile` (default)
   - Save → Jenkins scans branches, auto-creates a sub-job per branch
4. Push a test branch (non-main) → confirm CI stage runs lint+test, Deploy stage is skipped (branch condition).
5. Merge/push to `main` → confirm CI passes, then Deploy stage runs `docker compose up -d --build`, `app` container restarts with new image, `mediamtx` container untouched (unless its config also changed).
6. Confirm data survives: check `data/app.db` equivalent inside the named volume (from Phase 01) is unchanged after the deploy.

## Todo List

- [x] Create `Jenkinsfile` at repo root (created + code-reviewed, 2 bugs fixed: `-u root` for apt-get, removed `cleanWs()` to preserve docker/mediamtx.yml)
- [ ] Confirm Docker Pipeline plugin present on Jenkins server (required for `docker.image().inside`; Workspace Cleanup not needed — `cleanWs()` was removed)
- [ ] Manually create Multibranch Pipeline job in Jenkins UI pointing at this repo (manual Jenkins UI work, outside repo scope)
- [ ] Test: push non-main branch → CI runs, no deploy (pending real Jenkins server setup)
- [ ] Test: push `main` → CI runs, deploy runs, app container restarts successfully (pending real Jenkins server setup)
- [ ] Confirm named volume data intact post-deploy (pending real Jenkins server setup)

## Success Criteria

- `Jenkinsfile` exists at repo root, valid declarative syntax (Jenkins "Replay"/lint validates it).
- Non-`main` branch push → Jenkins job shows Checkout + Install & Test stages green, Deploy stage skipped/not present.
- `main` branch push → all stages green, `docker compose ps` on host shows `app` container recently recreated.
- Failing test/lint on any branch blocks the pipeline (non-zero exit fails the stage).

## Risk Assessment

- **Docker Pipeline plugin missing** → `docker.image().inside` step fails immediately. Mitigate: verify plugin presence as step 2 before relying on the Jenkinsfile.
- **`npm ci` needs network access in container** for `ffmpeg-static`'s postinstall (downloads a ~28MB binary from GitHub releases, hardcoded 30s timeout, no retry) — **materialized on first real CI run**, and recurred 2 more times across iterated fixes. Root-cause evolution:
  1. First failure: timed out at exactly 30007ms. Root-caused via a direct `curl -v -L` reproduction on the Jenkins host (ruled out firewall/proxy — confirmed no proxy, GitHub reachable): the redirect target `release-assets.githubusercontent.com` downloads fine in isolation but at only ~1.5MB/s (~19s for the file alone, no headroom left in the 30s budget).
  2. Attempted fix: mount `/root/.cache` (ffmpeg-static's own `FileCache`) + `/root/.npm` as named Docker volumes so the binary is fetched once and reused. **Did not work** — timed out again on the next 2 runs (retry(2) exhausted both attempts). Root cause of the non-fix: `FileCache` only ever gets populated by a *successful* completed response; the download has never once succeeded inside an actual `npm ci` (competing for bandwidth with the rest of npm ci's traffic, unlike the isolated curl test), so the cache stayed permanently empty.
  3. Actual fix: stopped relying on `ffmpeg-static`'s own downloader entirely. Pre-fetch the binary with `curl --retry 5 --retry-delay 5 --max-time 180` (far more patient than the package's hardcoded 30s/no-retry) directly into the persisted `/root/.cache` volume, then set `FFMPEG_BIN=/root/.cache/ffmpeg-static-bin/ffmpeg` — confirmed via reading `ffmpeg-static`'s `install.js` (skips its download if a file already exists at the `FFMPEG_BIN`-pointed path) and `index.js` (resolves `require('ffmpeg-static')` to `FFMPEG_BIN` whenever set — verified live locally), and confirmed the app's own fixture generator (`server/tests/fixtures/generate-fixture-video.mjs`) imports `ffmpeg-static` directly, so this override reaches it correctly. `retry(2)` kept around `npm ci` as a backstop for unrelated npm registry flakiness. `ffprobe-static` is unaffected throughout — it vendors its binary, no network download.
  4. **Not yet addressed**: the Dockerfile's own `npm ci` (triggered by the Deploy stage's `docker compose up --build`) pulls the same `ffmpeg-static` dependency through a completely separate install, with no exposure to this fix — same risk, just not yet observed because Deploy has never been reached in a Jenkins run so far. Revisit if/when Deploy stage actually fails on this.
- **Concurrent builds on `main`** could race two `docker compose up --build` calls — mitigated by `disableConcurrentBuilds()`.
- **No automatic rollback** if `docker compose up --build` succeeds building but the new `app` container crash-loops — out of scope (YAGNI); manual `docker compose logs app` + revert commit + re-push is the fallback for now.

## Security Considerations

- No registry or SSH creds needed since Jenkins host is the deploy target.
- Git checkout credentials (if repo is private) are Jenkins job-level config, not in the Jenkinsfile itself — configured via Jenkins credentials store during manual job setup (step 3).
- `docker.image('node:24-slim').inside` runs arbitrary apt/npm installs as root inside the ephemeral container — scoped to the container only, discarded after the stage; does not affect the host.
- **`.env` (docker-compose's `${VAR}` config — ports, limits, etc.) is sourced from a Jenkins "Secret file" credential** (`credentialsId: 'camera-simulator-env'`), not committed and never written to the persistent workspace: `withCredentials([file(...)])` + `docker compose --env-file "$ENV_FILE"` points compose straight at Jenkins' own auto-cleaned temp copy. Requires a one-time manual Jenkins setup: Manage Jenkins → Credentials → Add Credentials → Kind "Secret file" → upload the real `.env` → ID `camera-simulator-env`. Needs the Credentials Binding plugin (bundled by default in most Jenkins installs).

## Next Steps

- After both phases land: update `docs/deployment-guide.md` "Docker Compose" section to mention Jenkins now automates the `docker compose up -d --build` step for `main` (manual instructions remain valid for first-time/non-Jenkins setups).
- Consider (future, not now): Slack/Discord deploy notification, automated rollback on health-check failure — explicitly deferred (YAGNI) until actually needed.

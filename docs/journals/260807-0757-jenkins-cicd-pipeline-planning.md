# Jenkins CI/CD Pipeline Planning Session

**Date**: 2026-08-07 ~1.5h
**Severity**: Medium (design decision impacts data persistence; implementation pending)
**Component**: Jenkins CI/CD pipeline, Docker Compose volume migration, deployment automation
**Status**: Planned (not yet implemented)

## What Happened

User requested Jenkinsfile for CI/CD (repo had unrelated GitHub Actions templates — skill-lint, semantic-release, Discord hooks — not wired to the app). Brainstorm captured Jenkins architecture: CI (lint+test) runs on every branch in ephemeral node:24-slim container via Docker Pipeline; CD (build+deploy) triggers only on main push, runs `docker compose up -d --build` directly on the Jenkins host (no SSH, no registry — Jenkins host IS the deploy target). Mid-brainstorm, identified a Docker volume gotcha: docker-compose.yml currently binds `./data:/app/data` as a relative path, but Jenkins workspace directories can be cleaned/rebuilt via `cleanWs()` or multibranch churn. Made design decision: migrate to named Docker volume (`camera-simulator-data`) so SQLite DB and uploaded videos survive Jenkins workspace lifecycle. Wrote brainstorm report + 2-phase implementation plan (phase 01: docker-compose migration + docs update; phase 02: Jenkinsfile + Docker Pipeline setup). Plan marked active.

## The Brutal Truth

This was pure planning — no code written, no risk incurred. But the design decision (named volume) is pragmatic at the cost of operational friction. Backup/restore now requires `docker run --rm -v camera-simulator-data:/data -v /tmp:/backup alpine tar czf /backup/data.tgz -C /data .` instead of `cp -r data/ backup/`. Not hard, just less convenient. Docs must be updated to match, otherwise whoever deploys this forgets and loses data on the first workspace cleanup. Gotcha embedded.

## Technical Details

**Architecture locked:**
- CI triggers: every branch push → `docker run --rm node:24-slim npm run lint && npm test` (no app service needed)
- CD triggers: `main` branch only → build + deploy to same host via `docker compose up -d --build`
- Jenkins server: Docker only (no Node installed), runs on the deploy target, no container registry, no SSH
- Workspace management: Jenkins can rebuild workspace → binds paths relative to workspace root

**Volume migration rationale:**
- **Before**: `./data:/app/data` (relative bind mount) → path resolved relative to docker-compose invocation CWD → workspace rebuild changes root → data orphaned
- **After**: `camera-simulator-data:/app/data` (named volume) → lives in Docker's own storage graph → fully decoupled from Jenkins workspace → survives all `cleanWs()` operations

**Implementation plan:**
1. **Phase 01**: Update docker-compose.yml volume definition, migrate any existing ./data content into named volume (one-time manual step), update docs/deployment-guide.md with new backup/restore procedures using docker run volume mounts
2. **Phase 02**: Write Jenkinsfile (declarative pipeline: Checkout → Install-and-Test container stage → Deploy container stage gated to main branch)

**Unresolved assumptions:**
- Jenkins Docker Pipeline plugin installed and working on server
- Jenkins Workspace Cleanup plugin available (not strictly required, but validates workspace churn scenario)
- Multibranch Pipeline job created manually in Jenkins UI (can't automate from repo; Jenkins DSL plugins exist but out of scope for this session)

## What We Tried

1. **Brainstorm questions**: Asked user 4 key questions (CI vs CD trigger model, node availability on Jenkins host, deploy method, workspace churn handling). User clarified all. Efficient.

2. **Docker volume research**: Evaluated bind mount lifecycle under Jenkins workspace management; tested named volume semantics against `docker compose` spec; confirmed volumes persist across `cleanWs()` and workspace rebuilds.

3. **Documentation strategy**: Decided to update deployment-guide.md with explicit backup/restore procedures using docker run so future operators don't guess (and lose data).

## Root Cause Analysis

**Why bind mount was a landmine**: Jenkins multibranch pipelines can rebuild workspace directories (via `cleanWs()`, branch churn, or explicit cleanup). Relative paths like `./data` are resolved from the workspace root. If workspace gets deleted, the path is dead; SQLite DB orphaned. Named volumes are Docker's responsibility, not Jenkins's — completely decoupled from workspace lifecycle.

**Why this wasn't obvious upfront**: Container networking and volume semantics are orthogonal concerns to CI/CD pipeline sequencing. Only surfaces when you ask "what happens on workspace cleanup?" — developer mental model usually assumes `./data` is persistent, not relative to a ephemeral path.

**Why docs matter here**: Without updated backup/restore procedures, operators will assume `cp -r data/` works and lose data on first workspace rebuild. Preventable by explicit documentation.

## Lessons Learned

1. **Named volumes explicit when CI/CD can nuke workspaces**: Jenkins workspace churn is real; relative bind mounts are a footgun. Always use named volumes for stateful services in CI/CD unless you want data loss surprises.

2. **Backup/restore procedures must match deployment topology**: Docker bind mounts ≠ docker named volumes in tooling. Document exact `docker run` commands so operators copy-paste correctly.

3. **Brainstorm upfront catches design gotchas**: Asking "what if Jenkins workspace gets cleaned?" during planning caught this before code. Saved rework.

4. **Manual Jenkins job setup is fine; auto-as-code is overkill**: Multibranch Pipeline UI setup is one-time, low-complexity task. Jenkins DSL/scripted approaches add complexity. Decided not to automate.

## Next Steps

1. **[Phase 01]** Migrate docker-compose.yml to named volume `camera-simulator-data`, write one-time migration script (if ./data exists locally), update docs/deployment-guide.md with docker-run-based backup/restore procedures.

2. **[Phase 02]** Write Jenkinsfile (declarative pipeline, checkout + lint/test container stage + deploy stage for main only).

3. **[Pre-implementation validation]** Confirm on Jenkins server: Docker Pipeline plugin installed, Workspace Cleanup plugin available (optional but useful for testing cleanup scenarios).

4. **[Manual setup]** Create Multibranch Pipeline job in Jenkins UI pointing to this repo, configure branch source (GitHub), trigger on PR + push to main.

5. **[Testing]** Validate CI runs on branch pushes (no deploy), CD runs+deploys only on main push, workspace cleanup doesn't orphan data.

6. **[Documentation update]** Record in docs/deployment-guide.md: named volume persistence guarantees, backup/restore commands, Jenkins Multibranch Pipeline setup checklist.

---

## Summary

**Status:** Planned

Designed Jenkins CI/CD pipeline: brainstorm with user clarified architecture (Docker Pipeline for ephemeral test environment, local deploy on host, no registry/SSH); identified and mitigated Docker volume gotcha (relative bind mount orphaning under Jenkins workspace churn → switched to named volume); wrote 2-phase plan (docker-compose migration + Jenkinsfile). Planning complete, no code yet. Design sound; implementation ready to begin. One docs debt: backup/restore procedures must match new named-volume topology.

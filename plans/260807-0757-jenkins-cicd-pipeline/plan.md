---
title: "Jenkins CI/CD Pipeline"
description: "Add Jenkinsfile for CI (lint+test in container, every branch) + CD (docker compose build/deploy on host, main branch only), backed by a named Docker volume for data persistence."
status: in-progress
priority: P2
effort: 3h
branch: main
tags: [infra, ci-cd, docker, deployment]
blockedBy: []
blocks: []
created: 2026-08-07
---

# Jenkins CI/CD Pipeline — Implementation Plan

## Overview

Repo has no CI/CD actually exercising this app's own build/test/lint/deploy (`.github/workflows/*.yml` are unrelated template checks). Jenkins server is already installed on the deploy target itself — no SSH, no registry push needed. Add a `Jenkinsfile`: CI (lint+test in `node:24-slim` container) on every branch, CD (`docker compose up -d --build` on host) only on `main`. Switch `app` service's `/app/data` from bind mount `./data` to a named Docker volume first, so Jenkins workspace rebuilds/cleanup can never touch persisted data (SQLite DB + uploaded videos).

Full design rationale: [brainstorm-260807-0757-jenkins-cicd-pipeline.md](../reports/brainstorm-260807-0757-jenkins-cicd-pipeline.md)

## Phases

| Phase | Name | Status |
|-------|------|--------|
| 1 | [Docker Compose Named Volume Migration](./phase-01-docker-compose-named-volume-migration.md) | complete |
| 2 | [Jenkins CI/CD Pipeline](./phase-02-jenkins-cicd-pipeline.md) | complete |

Phase 2 depends on Phase 1 (Jenkinsfile's deploy stage runs against the updated `docker-compose.yml`).

## Dependencies

- Jenkins server already installed on deploy host, with Docker + Docker Compose v2 available and Docker socket accessible to the Jenkins user.
- Jenkins Docker Pipeline plugin (for `docker.image().inside`) — standard in most Jenkins installs; verify during Phase 2.
- Outbound internet from Jenkins agent (npm registry, ffmpeg-static/ffprobe-static binary downloads).

# Phase 01 — Docker Compose Named Volume Migration

## Context Links

- [plan.md](./plan.md)
- [Brainstorm report](../reports/brainstorm-260807-0757-jenkins-cicd-pipeline.md)
- `docker-compose.yml` (current: `./data:/app/data` bind mount)
- `docs/deployment-guide.md` (documents `./data` as the backup target — needs update)

## Overview

- Priority: P1 (blocks Phase 02 — deploy stage must run against the final compose config)
- Status: Complete (code + docs done, config-validated via `docker compose config`; NOT run end-to-end — no Docker daemon available this session)
- Switch `app` service's data volume from relative bind mount `./data` to named Docker volume `camera-simulator-data`, so future Jenkins workspace rebuilds/`cleanWs()` can never orphan or delete persisted data (SQLite DB, uploaded videos, TLS certs, generated `mediamtx.yml`).

## Key Insights

- Local `data/` already holds real content (`app.db`, `app.db-shm/-wal`, `auto.crt/.key`, `uploads/`, `mediamtx.yml`) — same will be true on any server that already ran `docker compose up`. Migration must be **non-destructive**: copy existing bind-mount contents into the new named volume before switching, not just swap the compose key and lose data.
- Named volumes live under Docker's storage root (`docker volume inspect` to find path), independent of the directory `docker-compose.yml` is invoked from — this is what makes Jenkins-workspace churn safe.
- `docker compose down -v` deletes named volumes — Jenkinsfile (Phase 02) must never use `-v`.

## Requirements

- Functional: `app` container's `/app/data` persists across `docker compose up -d --build` cycles regardless of which directory the compose command runs from.
- Functional: existing bind-mount data (if any) migrates into the new volume without loss, one-time, before first deploy with the new compose file.
- Non-functional: no change to app runtime behavior — `DATA_DIR` env var and in-container path (`/app/data`) stay the same; only the host-side volume type changes.

## Architecture

Before: `./data` (host dir, relative to compose invocation) → bind mount → `/app/data` (container)
After: `camera-simulator-data` (Docker-managed named volume) → `/app/data` (container)

```yaml
services:
  app:
    volumes:
      - camera-simulator-data:/app/data   # was: ./data:/app/data

volumes:
  camera-simulator-data:
```

## Related Code Files

- Modify: `docker-compose.yml` — swap bind mount for named volume, add top-level `volumes:` block
- Modify: `docs/deployment-guide.md` — update "Data" section (native vs Docker) and any backup instructions to reflect named-volume backup procedure

## Implementation Steps

1. Edit `docker-compose.yml`:
   - In `services.app.volumes`, replace `./data:/app/data` with `camera-simulator-data:/app/data`
   - Add top-level `volumes:\n  camera-simulator-data:` block
2. **One-time migration** (run manually on any host that already has a populated `./data` dir, BEFORE first `docker compose up -d --build` with the new compose file):
   ```bash
   docker compose down          # stop app (mediamtx unaffected, stateless)
   docker volume create camera-simulator-data
   docker run --rm \
     -v "$(pwd)/data":/from \
     -v camera-simulator-data:/to \
     alpine sh -c "cp -a /from/. /to/"
   docker compose up -d --build   # now using new compose file + volume
   ```
   Verify: `docker run --rm -v camera-simulator-data:/data alpine ls -la /data` shows `app.db`, `uploads/`, etc.
3. Update `docs/deployment-guide.md`:
   - "Data" section: state data now lives in named volume `camera-simulator-data`, not a host directory, for Docker deployments (native deployment's `DATA_DIR` behavior is unchanged — this only affects Docker Compose).
   - Add backup command:
     ```bash
     docker run --rm -v camera-simulator-data:/data -v "$(pwd)":/backup alpine \
       tar czf /backup/camera-simulator-data-backup.tar.gz -C / data
     ```
   - Add restore command (inverse of migration step 2, for completeness).
4. On dev machine, verify docker compose still starts cleanly with the new volume (no existing prod data to migrate locally — a fresh named volume is fine for local dev/test).

## Todo List

- [x] Edit `docker-compose.yml` (bind mount → named volume)
- [x] Write migration commands into `docs/deployment-guide.md` (one-time, pre-existing-data case)
- [x] Write backup/restore commands into `docs/deployment-guide.md`
- [x] `docker compose config` validates syntax — confirms named volume resolves to `camera-simulator_camera-simulator-data`
- [ ] **NOT run**: actual `docker compose up -d --build` — Docker Desktop daemon was not running on the dev machine this session, so the compose file was never actually executed end-to-end. Needs a real run (dev or server) before trusting this in production.
- [ ] Confirm `docker compose down` (no `-v`) leaves volume + data intact across a restart (not tested — no prior prod data to migrate, and daemon unavailable)

## Success Criteria

- `docker-compose.yml` no longer references `./data` for the `app` service.
- `docker volume inspect camera-simulator-data` succeeds after `docker compose up`.
- Data (DB, uploads) survives `docker compose down && docker compose up -d --build` cycle.
- `docs/deployment-guide.md` backup/restore instructions match the new volume-based flow.

## Risk Assessment

- **Data loss if migration step skipped on a server with existing `./data` content** — mitigate by calling this out explicitly as a required one-time manual step before first deploy with the new compose file (not automated in Jenkinsfile, since it must run at most once and Jenkins CD stage should stay idempotent).
- **Accidental `docker compose down -v` in the future** wipes the volume — mitigate by never including `-v` in Jenkinsfile (Phase 02) and noting this explicitly in deployment-guide.md.

## Security Considerations

- No new secrets or credentials introduced. Named volume has the same access boundary as the bind mount (only the `app` container and host-with-Docker-access can reach it).

## Next Steps

- Phase 02 (Jenkinsfile) deploy stage assumes this compose file is already in place — do not implement Phase 02's deploy stage against the old bind-mount compose file.

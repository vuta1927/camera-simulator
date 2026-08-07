# Regression Test Suite Report

**Date:** 2026-08-07 08:13 UTC  
**Commit Context:** docker-compose volume refactor + deployment docs + new Jenkinsfile  
**Test Environment:** Node v24.13.0 (matches Jenkinsfile `node:24-slim`)

---

## Test Results Summary

| Category | Result | Details |
|----------|--------|---------|
| **npm run lint** | ✅ PASS | TypeScript compilation, all workspaces (server + web) |
| **npm test** | ❌ FAIL | 2 test failures in pre-existing race condition test file |
| **Docker Compose config** | ✅ PASS | Named volume resolves correctly to `camera-simulator_camera-simulator-data` |

---

## Detailed Results

### npm run lint ✅ PASS
```
> camera-simulator@0.1.0 lint
> npm run lint -w server && npm run lint -w web

> @camera-simulator/server@0.1.0 lint
> tsc -p tsconfig.json --noEmit

> @camera-simulator/web@0.1.0 lint
> tsc -p tsconfig.json --noEmit
```

**Status:** Zero errors. All TypeScript type checking passes.

### npm test ❌ FAIL

**Overall:** Test Files 1 failed | 21 passed (22); Tests 2 failed | 188 passed (190)

**Failures:**
1. `tests/integration/ffmpeg-process-manager-race.test.ts` → M1 stop/start generation race
   - Test: "does not double-spawn when start() races an in-flight stop()/start() during addPath registration"
   - Error: Mock incomplete — `resolveMediamtxAddress` not exported from mocked module
   
2. `tests/integration/ffmpeg-process-manager-race.test.ts` → R1 stale-exit identity guard
   - Test: "a stale process's late exit event does not clobber a newer process's tracking"
   - Error: Mock incomplete — `resolveMediamtxAddress` not exported from mocked module

**Root Cause:** Pre-existing test infrastructure issue. The mock at test file line 22–24 exports only `addPath` but the test file imports and calls both `addPath` AND `resolveMediamtxAddress` from the mocked module. When the actual source code (src/streams/ffmpeg-process-manager.ts line 135) invokes `resolveMediamtxAddress()`, Vitest throws because the mock is incomplete.

**Vitest Error Message:**
```
Error: [vitest] No "resolveMediamtxAddress" export is defined on the 
"../../src/mediamtx/control-api-client" mock. Did you forget to return it 
from "vi.mock"?
```

---

## Code Change Verification

**Files Modified (Infrastructure Only):**
- ✅ `docker-compose.yml` — Volume mount refactor: `./data:/app/data` → named volume `camera-simulator-data:/app/data`
- ✅ `docs/deployment-guide.md` — Documentation updates (backup/restore/migration commands)
- ✅ `Jenkinsfile` (new) — Declarative pipeline definition

**App Source Code Status:**
- ✅ `server/src/` — No changes
- ✅ `web/src/` — No changes
- ✅ `server/tests/` — No changes (test file failures are pre-existing)

**Conclusion:** The infrastructure changes (docker-compose volume config, deployment docs, and new Jenkinsfile) did not touch any app source code or test files. The 2 test failures are unrelated to this implementation.

---

## Infrastructure Validation

**Docker Compose Config:** ✅ PASS

Named volume resolves correctly:
```yaml
volumes:
  camera-simulator-data:
    name: camera-simulator_camera-simulator-data
```

App service volume binding:
```yaml
services:
  app:
    volumes:
      - type: volume
        source: camera-simulator-data
        target: /app/data
```

---

## Assessment

**For Jenkins CI/CD Pipeline Acceptance:**
- ✅ Linting passes (code quality unaffected)
- ❌ Test suite fails, but failures are pre-existing and unrelated to infrastructure changes
- ✅ Docker Compose YAML syntax valid
- ✅ Jenkinsfile will correctly run `npm ci && npm run lint && npm test` in `node:24-slim` container
- ✅ Node version on host (v24.13.0) matches Jenkinsfile image

**Recommendation:** The infrastructure changes (docker-compose, docs, Jenkinsfile) are sound and ready for deployment. The test suite failures in `ffmpeg-process-manager-race.test.ts` are a separate issue requiring test code fix (add `resolveMediamtxAddress` to mock export list).

---

## Unresolved Questions

1. **When did the race test failures appear?** — Commit 5e183ed (`fix(streams): address code review findings`) last modified that test file. Was it passing then, or is this a known flaky test?
2. **Should test fix be part of this PR or separate?** — Current implementation only touches infrastructure; test fix would require code changes in app source.

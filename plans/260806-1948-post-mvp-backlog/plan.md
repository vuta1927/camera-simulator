---
title: "Post-MVP Backlog — Known Limitations"
description: "Close the 6 known limitations from the roadmap: WHEP preview transcode, runOnDemand, transcode CPU policy, light theme, paths pagination, Firefox WHEP robustness."
status: complete
priority: P2
effort: 18h
branch: main
tags: [post-mvp, streams, mediamtx, whep, frontend]
created: 2026-08-06
---

# Post-MVP Backlog

Scope = the 6 **Known Limitations** in `docs/project-roadmap.md`. "Future Enhancements" are out of scope.

## Phases

| # | Phase | Items | Effort | Status |
|---|-------|-------|--------|--------|
| 01 | [MediaMTX pagination & transcode policy](phase-01-mediamtx-pagination-and-transcode-policy.md) | #5, #3 | 3.5h | complete |
| 02 | [WHEP preview transcode](phase-02-whep-preview-transcode.md) | #1 | 5h | complete |
| 03 | [runOnDemand mode](phase-03-run-on-demand-mode.md) | #2 | 5h | complete |
| 04 | [Light theme & Firefox WHEP robustness](phase-04-light-theme-and-firefox-whep.md) | #4, #6 | 4.5h | complete |

Sequential, single agent. Each phase is independently testable and shippable.

## Dependency graph

```
01 (no schema change)  →  02 (migration 0001, extends transcode counting from 01)
                       →  03 (migration 0002, reuses preview-manager patterns from 02)
04 (frontend only)     —  must run after 02, both touch whep-player.tsx
```

## Cross-cutting decisions (binding for all phases)

1. **Schema changes use drizzle-kit migrations, not recreate.** `server/drizzle/0000_colossal_moon_knight.sql` + `server/src/db/migrate.ts` already run drizzle migrations at boot. New columns are added via `npx drizzle-kit generate` (produces `0001_*.sql`, `0002_*.sql`) and MUST be nullable or `NOT NULL DEFAULT <literal>` — SQLite `ALTER TABLE ADD COLUMN` cannot add a NOT NULL column without a constant default. Existing `data/app.db` upgrades in place. No data loss, no recreate.
2. **Status stays derived, never stored.** New behaviours reuse the existing `StreamStatus` union; no new status values.
3. **ffmpeg args stay in pure builder functions.** No inline arg arrays in process managers.
4. **MediaMTX v1.20.0 stays pinned.** Any new path-config key must be verified against the real binary via the existing `SMOKE=1` harness before it is relied on.
5. **Windows-first process handling.** Any new child process registers in the PID registry and is killed via `killTree` (`taskkill /PID <pid> /T /F`).
6. **All files <200 LOC.** New behaviour goes in new focused modules, not by growing existing ones.
7. **130 existing tests must stay green.** Each phase adds tests to `server/tests/unit/` (pure functions) and `server/tests/integration/` (routes + stub MediaMTX).

## Rollback

Each phase is a separate commit range. Rollback = revert the commit; for 02/03 also delete the added column via a follow-up migration or leave it (unused, defaulted-off columns are inert). All new behaviour is off by default (`whepPreviewTranscode=false`, `runOnDemand=false`, `TRANSCODE_LIMIT_POLICY=warn` matching documented intent).

## Code review (2026-08-06)

`plans/reports/code-review-260806-2130-post-mvp-backlog.md` — DONE_WITH_CONCERNS, no Critical/High. All 5 Medium + 3 of 6 Low findings fixed in the follow-up commit:

- **M1** (on-demand wake unreachable from UI): detail page now connects the player while WAITING on on-demand streams (deliberate intent-to-watch); card thumbs stay RUNNING-only so browsing never wakes idle streams. WHEP-triggered wake relies on spike-untested S2 (WHEP reader parity) — if WHEP does not trigger runOnDemand on a real deployment, an RTSP viewer still does; noted as residual.
- **M2** (stale fallback URL on whepUrl change): `lastGoodUrlRef` invalidated when the target URL changes.
- **M3** (preview double-spawn on superseded addPath failure): generation guard added to the failure path.
- **M4** (WAITING masking a crash-looping fallback): on-demand WAITING rule now requires `retries===0 && lastExitCode===null`.
- **M5** (eager preview transcodes bypassed the limit): copy+preview (non-on-demand) start is gated as a transcode.
- Low: `runOnDemandRestart` now follows `loop` (finite clips don't replay forever); `WHEP_PREVIEW_START_DELAY_MS` NaN-guarded; stop-during-arming cleans up the just-registered preview path.
- Low, accepted as-is: `auto.key` recoverable from git history (mediamtx-generated self-signed throwaway, regenerated per boot — no history rewrite); client capacity hint may undercount vs server (cosmetic); `whep-preview-manager.ts` slightly over 200 LOC (cohesive).
- **Behaviour change to announce**: transcode limit default is now `warn` — deployments relying on the old hard 409 must set `TRANSCODE_LIMIT_POLICY=reject` (documented in deployment guide + roadmap).

## Success criteria (whole plan)

- 6 roadmap Known Limitations either closed or explicitly re-scoped with rationale in `docs/project-roadmap.md`.
- `npm test` green (130 existing + ~35 new).
- `npm run lint` clean, no file >200 LOC.
- README + `docs/system-architecture.md` + `docs/project-roadmap.md` updated.

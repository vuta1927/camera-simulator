---
name: project-review-workflow
description: How reviews are requested and reported in camera-simulator (report file path, status footer, test baseline)
metadata:
  type: project
---

Review tasks in this repo arrive with an explicit report path under `plans/reports/` (e.g. `code-review-{ts}-{slug}.md`) — write the file even though the subagent default says report findings inline; do both.
**Why:** the orchestration workflow archives reviews next to plans; the parent lead reads the file plus the status footer.
**How to apply:** end every review with `**Status:** DONE|DONE_WITH_CONCERNS|BLOCKED`, `**Summary:**`, `**Concerns/Blockers:**`. Severity-rank Critical/High/Medium/Low with file:line + concrete failure scenarios; concision over grammar; unresolved questions at end. Test baseline as of 2026-08-06: 204 green (190 server vitest, 14 web vitest); run `npm test` from repo root to verify. Do NOT modify code during reviews.

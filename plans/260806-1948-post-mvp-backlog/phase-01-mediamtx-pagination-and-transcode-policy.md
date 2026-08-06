# Phase 01 — MediaMTX paths pagination & transcode CPU policy

**Roadmap items:** #5 (>100 streams pagination, Low) · #3 (transcode CPU exhaustion, Medium)
**Priority:** P2 · **Status:** complete (2026-08-06) · **Effort:** 3.5h · **Blocks:** phase 02 (transcode counting)

## Context links

- `plan.md` (cross-cutting decisions)
- `docs/system-architecture.md` — status polling loop
- `docs/code-standards.md` — pure-function seams, test layout
- MediaMTX Control API: `GET /v3/paths/list` supports `page` + `itemsPerPage` (default 100). **Page indexing (0- vs 1-based) is unverified from docs — Step 2 verifies empirically against the pinned binary.**

## Overview

Two independent, no-schema-change backend changes. Ships first because it carries the least risk and phase 02 builds on the transcode-counting change.

**A. Pagination** — `listPaths()` currently returns only page 0 (100 items). With >100 paths every stream past the first 100 gets `pathInfo === undefined` in the poller → `ready:false`, `readers:0` → running streams silently report `STARTING`/`ERROR`.

**B. Transcode policy** — `MAX_CONCURRENT_TRANSCODES` is documented as a soft limit that warns, but `stream-actions.ts` actually throws a hard 409 `TRANSCODE_LIMIT`. Introduce `TRANSCODE_LIMIT_POLICY = 'warn' | 'reject'` (default `warn`) so behaviour matches the documented intent and `reject` is opt-in. Queue-wait and adaptive-limit are explicitly **out of scope** (YAGNI — note as future in the roadmap).

## Requirements

Functional
- `listPaths()` returns **all** paths regardless of count.
- `TRANSCODE_LIMIT_POLICY=warn`: start proceeds; a `warn`-level stream event `Concurrent transcode limit (N) exceeded` is appended; response is 200/201 as today.
- `TRANSCODE_LIMIT_POLICY=reject`: current behaviour — 409 `TRANSCODE_LIMIT`, no DB mutation.
- `GET /api/system` exposes `limits.transcodeLimitPolicy`.
- Web stream form shows a live "N of M transcodes active" hint when `mode=transcode`.

Non-functional
- Pagination adds ≤1 extra HTTP round-trip in the common case (<1000 paths) — poller runs every 1s, so no per-page chattiness at normal scale.
- Hard safety cap on the page loop (no unbounded fetch if MediaMTX reports a bogus `pageCount`).
- No behavioural change for existing deployments other than the warn/reject default flip (documented).

## Architecture / data flow

```
status-poller tick ─→ listPaths()
                         │  page=0&itemsPerPage=1000
                         ├─ resp {itemCount, pageCount, items[]}
                         └─ while (acc.length < itemCount && page+1 < pageCount && page < MAX_PAGES) fetch next
                      ─→ MediamtxPathListItem[]  (unchanged downstream contract)

POST /api/streams/:id/start ─→ startFileStream
                                 └─ enforceTranscodeLimit(row, activeCount, policy)   ← pure
                                      'reject' → throw AppError(409)
                                      'warn'   → return {warning: string} → eventLog.append(level:'warn')
```

Pagination is contained entirely inside `control-api-client.ts`; the exported signature `listPaths(): Promise<MediamtxPathListItem[]>` does not change, so poller/reconcile code is untouched.

## Related code files

Modify
- `server/src/mediamtx/control-api-client.ts` (150 LOC) — page loop in `listPaths()`; add `MAX_LIST_PAGES` const + `PATHS_PAGE_SIZE = 1000`.
- `server/src/config/env.ts` — add `TRANSCODE_LIMIT_POLICY: z.enum(['warn','reject']).default('warn')`.
- `server/src/streams/stream-actions.ts` (182 LOC) — replace the inline limit throw with a call into the new pure policy module + event-log append on warn.
- `server/src/system/system-routes.ts` — add `transcodeLimitPolicy` to `limits`.
- `shared/src/api-types.ts` — `SystemInfoResponse.limits.transcodeLimitPolicy: 'warn' | 'reject'`.
- `web/src/features/streams/encoding-fieldset.tsx` (87 LOC) — transcode-count hint line.
- `.env.example`, `README.md` env table, `docs/deployment-guide.md` env reference.
- `server/tests/helpers/mediamtx-stub-server.ts` — honour `page`/`itemsPerPage` on `/v3/paths/list` and return `itemCount`/`pageCount`.

Create
- `server/src/streams/transcode-limit-policy.ts` (~35 LOC, pure) —
  ```ts
  export type TranscodeLimitPolicy = 'warn' | 'reject';
  export type LimitDecision = { allow: true; warning: string | null } | { allow: false; message: string };
  export function decideTranscodeLimit(input: {
    mode: 'copy' | 'transcode'; activeTranscodes: number; limit: number; policy: TranscodeLimitPolicy;
  }): LimitDecision;
  ```
- `server/tests/unit/transcode-limit-policy.test.ts`
- `server/tests/integration/paths-pagination.test.ts`

Delete — none.

## Implementation steps

1. **Stub-server pagination support.** Extend `mediamtx-stub-server.ts` `/v3/paths/list` to read `page`/`itemsPerPage` from the query, slice its path array, and return `{ itemCount, pageCount, items }`. Add a helper to seed N synthetic paths.
2. **Verify page indexing empirically.** Add an assertion to the existing `SMOKE=1` suite (or a one-off script run manually) that boots real MediaMTX v1.20.0, adds 3 paths, requests `?itemsPerPage=2&page=0` and `page=1`, and records which index returns the first item. **Encode the verified answer as a comment in `control-api-client.ts`.** If real-binary verification is not possible in this environment, implement the loop defensively (see step 3) and mark it as verified-against-stub-only in the phase report.
3. **Implement the page loop** in `listPaths()`:
   - Request `?itemsPerPage=1000&page=<n>` starting at `n = 0`.
   - Accumulate `items`; stop when `acc.length >= itemCount`, or `items.length === 0`, or `n + 1 >= pageCount`, or `n >= MAX_LIST_PAGES (20)`.
   - Deduplicate by `name` before returning (defensive against off-by-one page indexing — this is what makes the implementation safe regardless of the step-2 answer).
   - Keep the existing 3s `AbortSignal.timeout` **per request**.
4. **Write the pure policy module** `transcode-limit-policy.ts` per the signature above. `mode !== 'transcode'` → `{allow:true, warning:null}`. Under limit → same. At/over limit → `policy==='reject'` ? `{allow:false, message:'Max concurrent transcodes (N) reached'}` : `{allow:true, warning:'Concurrent transcode limit (N) exceeded — CPU may saturate'}`.
5. **Wire into `stream-actions.ts`.** In `startFileStream`, replace the inline `if (...) throw new AppError('TRANSCODE_LIMIT', ...)` with `decideTranscodeLimit(...)`; on `allow:false` throw the same `AppError('TRANSCODE_LIMIT', 409, decision.message)` (preserve the existing error code + no-DB-mutation ordering); on `warning !== null` append a `warn` stream event after the successful spawn.
6. **Surface in `/api/system`** and `shared/src/api-types.ts`.
7. **Web hint.** In `encoding-fieldset.tsx`, when `mode === 'transcode'`, render a muted line: `{activeTranscodes} of {maxConcurrentTranscodes} transcodes active` (+ amber text and a "starting may saturate CPU / will be rejected" suffix keyed off the policy). Derive `activeTranscodes` from the already-cached `useStreams()` list (`s.mode==='transcode' && s.status==='RUNNING'`) and limits from `useSystemInfo()`. No new fetches.
8. **Docs:** `.env.example` + README env table + deployment guide row for `TRANSCODE_LIMIT_POLICY`.
9. `npm run lint && npm test`.

## Todo list

- [x] 1. Stub server honours `page`/`itemsPerPage`, returns `itemCount`/`pageCount` (+ `seedPaths`/`forcePageCount` helpers)
- [x] 2. Real-binary page indexing: **verified-against-stub-only** — smoke suite blocked by a live Docker/WSL instance holding ports 8554/9997/8889; defensive dedupe makes both indexings correct (per step-2 contingency). 0-based per mediamtx v3 OpenAPI, recorded in code comment.
- [x] 3. `listPaths()` page loop + dedupe + `MAX_LIST_PAGES` cap
- [x] 4. `transcode-limit-policy.ts` pure module
- [x] 5. `stream-actions.ts` wiring + warn event
- [x] 6. `env.ts` + `/api/system` + `shared/api-types.ts`
- [x] 7. `encoding-fieldset.tsx` transcode-count hint (uses `text-status-starting` amber token)
- [x] 8. `.env.example`, deployment-guide (README env section defers to deployment-guide — no separate table)
- [x] 9. Tests: unit policy matrix (7); integration pagination (4, incl. 1500-path two-page + bogus pageCount); warn-policy suite (2); existing 409 suite pinned to `transcodeLimitPolicy: 'reject'`
- [x] 10. `npm run lint && npm test` green — 145 passed (130 existing + 15 new)

**Deviation:** `better-sqlite3` pinned `^13.0.3 → ^12.4.6`: v13.0.3 publishes no prebuilt binaries and this machine's VS 2022 lacks the C++ workload (node-gyp build impossible); v12.x ships official win32-x64 prebuilds for Node 22. API-compatible, all tests green.

## Tests to add

Unit — `transcode-limit-policy.test.ts` (~8 cases): copy mode always allows; under/at/over limit × warn/reject; limit=1 edge; warning text contains the limit number.

Integration — `paths-pagination.test.ts` (~4 cases): stub with 250 paths returns 250 items; stub with 0 paths returns `[]`; stub reporting `pageCount:99` but empty items on page 1 terminates (no infinite loop); duplicate names across pages are deduped.

Integration — extend `stream-routes.test.ts` (~3 cases): with `MAX_CONCURRENT_TRANSCODES=1` and policy `reject`, second transcode start → 409 `TRANSCODE_LIMIT` and `desiredState` unchanged; with policy `warn`, second start → 200 and a `warn` event is present in `GET /api/streams/:id/events`; `GET /api/system` returns the policy.

## Success criteria

- Stub seeded with 250 paths → poller-visible `listPaths()` returns 250 unique items.
- Page loop terminates in ≤20 requests under any stub response, including malformed `pageCount`.
- `TRANSCODE_LIMIT_POLICY` default `warn` → starting past the limit succeeds and logs a warn event; `reject` → 409, DB untouched.
- `GET /api/system` includes `limits.transcodeLimitPolicy`.
- Form shows the live count when transcode is selected.
- 130 existing tests + ~15 new all green.

## Risk assessment

| Risk | L×I | Mitigation |
|---|---|---|
| Page param is 1-indexed, loop skips page 0 or fetches a duplicate page | Med × Med | Dedupe by `name` + terminate on `items.length===0` makes both indexings correct; step 2 verifies |
| Poller latency grows with many pages (1s tick) | Low × Med | `itemsPerPage=1000` → 1 request up to 1000 paths; `inFlight` guard in poller already prevents tick overlap |
| Flipping default to `warn` lets users saturate CPU | Med × Low | Documented in README + surfaced in the form hint; `reject` is one env var away |
| Warn path masks a real capacity problem | Low × Med | Warn event is persisted in the stream event log and visible in the UI event list |

## Backwards compatibility

- No schema change, no migration.
- `listPaths()` signature unchanged → poller/reconcile untouched.
- **Behaviour change:** existing deployments that relied on the hard 409 must set `TRANSCODE_LIMIT_POLICY=reject`. Call this out in README and the roadmap entry.

## Security considerations

- No new endpoints, no new secrets. `/api/system` gains only a policy enum (non-sensitive).
- Page params are integers built server-side; no user input reaches the Control API URL.

## Next steps

Phase 02 extends the transcode active-count to include WHEP preview transcode processes.

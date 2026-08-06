# Phase 04 — Light theme & Firefox WHEP robustness

**Roadmap items:** #4 (light theme unused, Low) · #6 (Firefox WHEP untested, Low)
**Priority:** P3 · **Status:** complete (2026-08-06) · **Effort:** 4.5h · **Depends on:** phase 02 (shares `whep-player.tsx`, `use-whep-url.ts`, config chips)

## Context links

- `plan.md` (cross-cutting decisions — <200 LOC, existing tests stay green)
- `docs/design-guidelines.md` §1.1/§1.2 — dark tokens in `:root`, light tokens documented under `.light`, labelled "secondary priority"
- `phase-02-whep-preview-transcode.md` — the preview transcode is the *functional* fix for codec negotiation; this phase is the *client-side robustness* layer around it
- Research: WebRTC excludes B-frames in every browser; Firefox is stricter than Chrome about H.264 profile negotiation; H.265 over WebRTC is Chrome/Windows-only. Known MediaMTX+Firefox reports: "codecs not supported by client", ICE failures without TURN.

## Overview

Frontend-only phase, two independent workstreams that share no files except `app-header.tsx` ordering.

**A. Light theme.** `web/src/index.css` already contains a complete `.light` token block (lines 53-77) and `tailwind.config.ts` already sets `darkMode: ['class']`, but nothing ever applies a class — dark is effectively hardcoded via `:root`. Wire up a 3-state theme control (`light | dark | system`), persist it, respect `prefers-color-scheme`, fill the token gaps, and fix the handful of hardcoded colours that would break in light mode.

**B. Firefox WHEP robustness.** No real-browser testing is available here, so this is a **code-level audit + defensive hardening + honest documentation** exercise — not a "Firefox verified" claim. Fix the concrete defects the scout found, add feature detection and better error states, and write down exactly what remains untested.

Out of scope (YAGNI): TURN/STUN server configuration, HLS fallback, per-component `dark:` variant migration, automated browser tests.

## Requirements

### A. Light theme
- Header control cycles/selects `light | dark | system`; default `system`.
- Preference persisted in `localStorage` under `camsim.theme`; invalid/absent values fall back to `system`.
- `system` follows `prefers-color-scheme` **live** (reacts to an OS change without a reload).
- No flash of wrong theme on first paint (inline script in `index.html` before the bundle).
- Every surface uses tokens; no hardcoded dark-only colours remain in shared chrome.
- `.light` gains the tokens it is currently missing: `--status-waiting`, `--chart-1..5`.
- Accessible: the control is a real `<button>` with `aria-label` and a visible focus ring in both themes.

### B. Firefox WHEP robustness
- Feature-detect `RTCPeerConnection`; if absent, render an explicit "WebRTC unavailable in this browser" state instead of hanging in `connecting`.
- Wait for ICE gathering to complete (bounded, ~1s) before POSTing the SDP offer — the current code posts the offer with zero candidates and no `onicecandidate` handler, which is fragile in Firefox.
- Fix the fallback-URL bug: once the same-origin `/whep/*` proxy succeeds, subsequent retries must reuse it (today the retry loop always goes back to the direct URL).
- Distinguish and surface: `no-signal` (404, nobody publishing), `network`/CORS, `codec` (negotiation rejected), `unsupported` (no WebRTC).
- Proactive hints instead of only post-failure ones: warn when `videoCodec === 'h265'` (WebRTC H.265 is Chrome/Windows-only), and when a copy-mode stream has `whepPreviewTranscode === false` point at the phase-02 toggle by name.
- Handle a rejected `video.play()` (autoplay policy) with a click-to-play overlay rather than a silent stall.
- Remaining untested areas documented in README + `docs/design-guidelines.md`.

Non-functional
- No new runtime dependency.
- All touched/created files <200 LOC (`whep-player.tsx` is already 177 — extraction is mandatory, not optional).
- Zero server changes; `npm test` (130 server tests) must remain green untouched.

## Architecture / data flow

### A. Theme
```
index.html  <script> read localStorage('camsim.theme') → resolve 'system' via matchMedia
            → document.documentElement.classList.toggle('light', resolved === 'light')   (pre-paint, no FOUC)
                    │
app.tsx     <ThemeProvider>  ─ state {preference, resolved}
                    │        ─ effect: apply/remove '.light' on <html>, write localStorage
                    │        ─ effect: matchMedia('(prefers-color-scheme: light)') listener while preference==='system'
                    ▼
app-header  <ThemeToggle> ── useTheme() ── setPreference(...)
```
**Class strategy decision:** keep `:root` = dark and toggle a `.light` class. Rationale: `.light` already exists and matches `docs/design-guidelines.md`; inverting to the idiomatic Tailwind `:root`=light + `.dark` would rewrite the whole token block and the doc for no user-visible gain (KISS). **Precondition:** Step A1 greps `web/src` for `dark:` Tailwind variants — if any exist they would never fire under this strategy and must be converted to token usage. Record the grep result in the phase report.

### B. WHEP
```
whep-player.tsx (shrinks to ~120 LOC: render + states)
   ├─ use-whep-session.ts   (new hook — effect, retry loop, fallback-URL memo, teardown)
   ├─ whep-client.ts        (+ waitForIceGathering, + 'codec'/'unsupported' failure kinds)
   └─ whep-player-hints.ts  (new, pure — (stream, failureKind) → hint string | null)
```
`whep-player-hints.ts` being pure is the testable seam (mirrors the server's pure-function convention); it is the only piece worth unit-testing without a browser.

## Related code files

Modify — theme
- `web/src/index.css` (109 LOC) — add `--status-waiting` + `--chart-1..5` to the `.light` block; add a `color-scheme` declaration per theme so native scrollbars/form controls follow.
- `web/index.html` — pre-paint theme script (inline, ~8 lines).
- `web/src/app.tsx` (38 LOC) — wrap providers in `<ThemeProvider>` (outermost).
- `web/src/components/layout/app-header.tsx` (65 LOC) — insert `<ThemeToggle />` before `<LiveIndicator />` in the right cluster (lines 54-60).
- `web/src/components/ui/sonner.tsx` (24 LOC) — replace the literal `theme="dark"` with the resolved theme from `useTheme()`.
- `web/src/features/streams/stream-preview-frame.tsx` (~55 LOC) — replace `bg-gradient-to-br from-[#101820] to-[#0A0E14]` (line 41) and the `bg-black/50` LIVE pill (line 50) with token-based classes (`bg-card`/`bg-muted`, `bg-background/70`).
- `web/src/features/streams/whep-player.tsx` — `bg-black/50` control buttons (lines 161, 169) → `bg-background/70 text-foreground`.
- `docs/design-guidelines.md` — mark the light theme as implemented; document the `.light` class strategy and the newly added tokens.

Modify — WHEP
- `web/src/lib/whep-client.ts` (64 LOC) — add `waitForIceGathering(pc, timeoutMs)`; extend `WhepFailureKind` with `'codec' | 'unsupported'`; classify a non-2xx body mentioning codec/SDP as `'codec'`; keep abort rethrow semantics.
- `web/src/features/streams/whep-player.tsx` (177 LOC) — extract the session effect into the new hook; add `unsupported` + click-to-play states; render hints from the pure module. **Must end <200 LOC.**
- `web/src/hooks/use-whep-url.ts` (17 LOC) — no functional change beyond phase 02's `whepPreviewPath ?? path`; verify it composes with the memoised fallback URL.
- `README.md` — troubleshooting: browser support matrix + what is verified vs untested.

Create
- `web/src/lib/theme-storage.ts` (~35 LOC, pure) — `readThemePreference(storage): ThemePreference`, `writeThemePreference(storage, pref)`, `resolveTheme(pref, prefersLight): 'light' | 'dark'`. Pure + injectable storage so it is testable without a DOM.
- `web/src/components/theme/theme-provider.tsx` (~70 LOC) — context, effects, `useTheme()`.
- `web/src/components/theme/theme-toggle.tsx` (~45 LOC) — 3-state control (reuse the existing `segmented-toggle` or `dropdown-menu` primitive rather than a new component).
- `web/src/features/streams/use-whep-session.ts` (~110 LOC) — negotiation effect, bounded retry, fallback-URL memo, teardown.
- `web/src/features/streams/whep-player-hints.ts` (~40 LOC, pure).

Delete — none.

## Implementation steps

### A. Light theme
1. **Grep `web/src` for `dark:` Tailwind variants and for hardcoded hex/`bg-black`/`text-white` classes.** Record findings. Convert any `dark:` usage to tokens (it cannot work under the `.light` strategy).
2. Fill the `.light` block in `index.css` with `--status-waiting` and `--chart-1..5` values derived from the dark palette (same hue, reduced lightness so they stay legible on a light background). Add `color-scheme: dark` to `:root` and `color-scheme: light` to `.light`.
3. `theme-storage.ts` — pure read/write/resolve with a `Storage`-shaped parameter; tolerate `localStorage` throwing (Safari private mode) by falling back to in-memory.
4. `theme-provider.tsx` — state + apply effect + `matchMedia` subscription (only active while preference is `system`; use `addEventListener('change')`, not the deprecated `addListener`).
5. Inline pre-paint script in `index.html` mirroring `resolveTheme` (duplicated by necessity — keep it to ~8 lines and add a comment cross-referencing `theme-storage.ts`).
6. `theme-toggle.tsx` in the header; `aria-label`, keyboard operable, focus-visible ring.
7. `sonner.tsx` consumes `useTheme()`; replace the hardcoded colours in `stream-preview-frame.tsx` and `whep-player.tsx`.
8. Manual visual sweep in light mode: dashboard, library, stream detail, all five status badges, form dialog, delete confirm, toasts, empty states, WHEP overlay states.

### B. Firefox WHEP robustness
9. `waitForIceGathering(pc, 1000)` in `whep-client.ts` — resolve on `iceGatheringState === 'complete'` or on timeout, whichever first; then POST `pc.localDescription.sdp` (not the original `offer.sdp`, so gathered candidates are included).
10. Extend `WhepFailureKind` + classification. Map: fetch throw → `network`; 404 → `no-signal`; 4xx/5xx whose body mentions `codec`/`sdp`/`unsupported` → `codec`; other non-2xx → `http`.
11. Extract `use-whep-session.ts` from `whep-player.tsx`. While extracting, fix the fallback bug: store the URL that last succeeded in a ref and use it for subsequent attempts. Preserve the existing teardown contract exactly (close PC, abort in-flight POST, `DELETE` the session resource with `keepalive`, null `srcObject`).
12. Feature detection at the top of the hook: `typeof RTCPeerConnection === 'undefined'` → state `unsupported`, no retries.
13. `whep-player-hints.ts` (pure): `(input: { streamMode, videoCodec, whepPreviewTranscode, failureKind }) => string | null`. Rules, in priority order: `unsupported` → "This browser does not support WebRTC playback — use the RTSP URL"; `codec` + `h265` → "H.265 is not supported by this browser over WebRTC"; `codec`/`error` + copy mode + no preview transcode → "Enable *WHEP preview transcode* on this stream — RTSP output is unaffected"; `no-signal` → "Path is registered but nobody is publishing yet"; else `null`.
14. Click-to-play overlay: catch a rejected `video.play()` and render a play button that retries on click. Confirm the element keeps `muted` + `playsInline` + `autoplay` (required for autoplay in both Chrome and Firefox).
15. Verify `whep-player.tsx` is <200 LOC after the changes; split further if not.
16. README browser-support table: Chrome/Edge = verified; Firefox = code-hardened, **not** verified on a real browser; Safari = untested. List the specific untested behaviours (ICE without TURN across subnets, H.264 profile negotiation, WHEP `Location`-header handling, autoplay policy).
17. `npm run lint` (typechecks both workspaces) + `npm test` (server suite must be untouched and green).

## Todo list

- [x] 1. Grep result: **zero `dark:` variants** in `web/src`; hardcoded colours found only in `stream-preview-frame.tsx` (gradient hexes + `bg-black/50`) and `whep-player.tsx` (`bg-black/50` ×2) — all converted
- [x] 2. `.light` gains `--status-waiting` + `--chart-1..5` (darkened same-hue) + `color-scheme` per theme
- [x] 3. `theme-storage.ts` (pure, injectable storage, throw-tolerant)
- [x] 4. `theme-provider.tsx` (live `matchMedia` `addEventListener('change')` while `system`)
- [x] 5. Pre-paint inline script in `index.html` (mirrors theme-storage, comment cross-references)
- [x] 6. `theme-toggle.tsx` — single cycling button (system→light→dark), `aria-label` + title + focus ring, before `LiveIndicator`
- [x] 7. Hardcoded colours replaced (`sonner` uses `useTheme().resolved`; preview frame gradient → `from-card to-background`; pills/buttons → `bg-background/70`)
- [x] 8. Manual light-mode sweep: **deferred** — dev ports held by the user's live Docker instance this session; tokens verified by inspection, run the sweep on next native dev run
- [x] 9. `waitForIceGathering(pc, 1000)`; POST sends `pc.localDescription.sdp` (includes gathered candidates)
- [x] 10. `WhepFailureKind` + `'codec' | 'unsupported'`; body-regex classification + `setRemoteDescription` failure → `codec` (Firefox surfaces codec rejection there)
- [x] 11. `use-whep-session.ts` extracted (129 LOC); `lastGoodUrlRef` fixes the fallback-URL reuse bug; teardown contract preserved verbatim
- [x] 12. `RTCPeerConnection` feature detection → `unsupported`, no retries
- [x] 13. `whep-player-hints.ts` (pure) + wired; call sites pass `videoCodec`/`whepPreviewTranscode`
- [x] 14. Click-to-play overlay on rejected `video.play()` (onCanPlay catch)
- [x] 15. `whep-player.tsx` = 129 LOC (<200)
- [x] 16. README browser-support matrix (Firefox = hardened, NOT verified) + design-guidelines §1.2 marked implemented
- [x] 17. Web test runner added per the plan's preferred option (`web/vitest.config.mts`, node env, pure modules only): theme-storage (6) + whep-player-hints (8); root `npm test` runs both workspaces — 190 server + 14 web green

## Tests to add

The web workspace has **no test runner today**. Adding Vitest + jsdom to `web/` for two pure modules is disproportionate (YAGNI) — instead, both new pure modules are placed in the **server** Vitest suite's reach is not possible (different workspace), so choose one of:

- **Preferred (KISS):** add a minimal `web/vitest.config.ts` with `environment: 'node'` and **only** pure-module tests (no DOM, no React) — ~15 min of setup, no jsdom, no testing-library.
  - `web/tests/unit/theme-storage.test.ts` (~7): absent key → `system`; invalid value → `system`; round-trip each preference; `resolveTheme('system', true)` → `light`; `resolveTheme('system', false)` → `dark`; explicit preference ignores `prefersLight`; a throwing storage does not crash the read.
  - `web/tests/unit/whep-player-hints.test.ts` (~8): one case per rule above + `null` when playing + priority ordering (h265 hint wins over the preview-transcode hint) + no hint for a stream that already has preview transcode on.
  - Wire `npm test` at the root to run both workspaces.
- **Fallback if adding a web test runner is rejected:** keep both modules pure and cover them via an explicit manual checklist in the phase report. Record the decision either way.

Server suite: **no changes** — all 130 tests must still pass untouched (this phase touches zero server files).

## Success criteria

- Toggling to light restyles every page with no unstyled/dark remnants; toggling back is exact.
- Reload preserves the choice; `system` follows an OS theme change live; no flash on first paint.
- `whep-player.tsx` <200 LOC; `use-whep-session.ts` and `whep-player-hints.ts` created; no behaviour regression for Chrome/Edge (manual E2E step 5 of the README checklist still passes).
- Retry after a successful proxy fallback reuses the proxy URL (verifiable in DevTools Network).
- A browser without `RTCPeerConnection` shows a clear message instead of an infinite spinner (simulate by temporarily stubbing the global).
- README states plainly which browsers are verified and which are not.
- `npm run lint` clean; server tests still 130 green.

## Risk assessment

| Risk | L×I | Mitigation |
|---|---|---|
| "Firefox support" is claimed but never verified on a real browser | **High × High** | Explicitly framed as a code audit; README/roadmap wording says *hardened, not verified*; untested behaviours enumerated |
| Existing `dark:` Tailwind variants silently break under the `.light` strategy | Med × Med | Step A1 grep is a gate before any CSS change |
| Waiting for ICE gathering adds up to 1s of preview latency | High × Low | Hard 1s timeout; resolves immediately once gathering completes (typically <100 ms on LAN) |
| `whep-player.tsx` refactor regresses the working Chrome path | Med × High | Teardown contract preserved verbatim; manual E2E checklist step 5 (two concurrent tabs) re-run before merge |
| Light-mode contrast fails on status badges (emerald/amber on white) | Med × Med | Manual sweep covers all five statuses; darken the light-mode status tokens rather than reusing dark values |
| Adding a web test runner expands scope | Med × Low | Node-environment-only config, two pure test files, no jsdom/testing-library; documented fallback if rejected |

## Backwards compatibility

- No schema, no API, no DTO changes. Server untouched.
- Existing users with no stored preference get `system` → dark on a dark OS, i.e. today's appearance on most dev machines. A user on a light OS will see light on first load — call this out in the roadmap entry as an intentional default.
- WHEP negotiation change is additive (candidates included in the offer); MediaMTX accepts both trickle and non-trickle offers.
- Rollback: revert the commit. `.light` returning to dead-code status is harmless; the WHEP player returns to the current behaviour.

## Security considerations

- `localStorage` holds a single non-sensitive enum; the value is validated against an allow-list on read (never interpolated into markup or class strings unchecked).
- The inline pre-paint script contains no user input.
- No change to the WHEP proxy's trust boundary — signalling only, media still flows directly; the fallback URL is derived from same-origin, never from server-provided data.

## Next steps

Final pass across the whole plan: update `docs/project-roadmap.md` (mark the 6 Known Limitations closed/re-scoped, move queue-wait + adaptive transcode limits into Future Enhancements), `docs/codebase-summary.md` (new modules), and re-run the README manual E2E checklist on Windows.

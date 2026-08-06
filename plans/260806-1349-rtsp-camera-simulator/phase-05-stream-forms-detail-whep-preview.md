# Phase 05 — Stream Create/Edit, Detail Page & WHEP Preview

## Context links
- `docs/design-guidelines.md` §5.2–§5.5, §5.9, §5.11 (BINDING), wireframes `docs/wireframe/stream-create.html`, `stream-detail.html`
- Phase 03 (`POST/PATCH /api/streams`, `/api/streams/:id/events`), Phase 04 (shell, primitives, SSE cache)

## Overview
- **Priority:** P1 | **Status:** complete | **Effort:** 5h
- Create/Edit dialog with source-type + copy/transcode toggles, full stream detail page with live WebRTC preview, config summary and events log.

## Key insights
- Copy mode **disables** the encoding fieldset (opacity .45 + `pointer-events:none` + `aria-disabled`) — never hides it. Source type **swaps** sections (mutually exclusive concepts). Two different patterns on purpose; don't unify them.
- WHEP is a 3-step handshake, not a library: `RTCPeerConnection` → `recvonly` transceivers → `POST <whepUrl>` with `Content-Type: application/sdp` → `setRemoteDescription(answer)`. ~70 LOC, no dependency.
- The browser sits on :3000 but WHEP is on :8889 → cross-origin. Primary mitigation is MediaMTX `webrtcAllowOrigin: '*'` (set in phase 01); fallback is a Fastify reverse proxy `/whep/*`.
- Only file streams get an encoding config summary; external streams show publisher-detected values (may be empty until a publisher connects) — the UI must tolerate nulls.

## Requirements
**Functional**
- Dialog (640px) for create and edit; edit prefills; edit while RUNNING warns "changes apply after restart" and offers Restart on save.
- Source-type segmented toggle first field: `VIDEO FILE` | `EXTERNAL PUBLISHER`. Name + path fields and footer constant across variants; path auto-suggested from name (slugified) until user edits it.
- VIDEO FILE branch: source video select (from `/api/videos`, with inline "Upload video" link to library), mode toggle `COPY`|`TRANSCODE` + one-line explainer, encoding fieldset (codec select h264/h265, fps, bitrate, width×height, GOP, preset), audio radio row Copy/AAC/None, loop switch.
- EXTERNAL PUBLISHER branch: publish URL panel (§5.11) with copy button + hint + info note; optional publish user/password with "— optional" and help text.
- Validation on blur, revalidate on change; unit suffixes (`fps`, `kbps`, `frames`); server 400s mapped to the offending field; path uniqueness error inline.
- Detail page: header (name, status badge, `EXT`/`AUTH` chips, Start/Stop/Restart/Edit/Delete), preview panel with WHEP player, RTSP (or publish) URL row, config summary grid (mono values), events log panel (§5.9) fed by `/api/streams/:id/events` backfill + SSE append, auto-scroll w/ "↓ latest" chip, readers count.
- Player states: connecting / playing / no-signal (waiting) / error (with Retry); muted autoplay + unmute control; teardown on unmount and on status leaving RUNNING.

**Non-functional**
- Dirty-form confirm on Esc/backdrop close; focus trap + return focus; all controls labeled.
- Player must not leak `RTCPeerConnection`s across retries or route changes.

## Architecture
```
features/streams/stream-form-dialog.tsx
  ├─ source-type-toggle.tsx
  ├─ video-source-fields.tsx ─ mode-toggle.tsx ─ encoding-fieldset.tsx ─ audio-mode-radio.tsx
  ├─ external-publisher-fields.tsx ─ publish-url-panel.tsx
  └─ use-stream-form.ts (react-hook-form + zod resolver, shared/src schema shape)

routes/stream-detail-page.tsx
  ├─ stream-preview-frame (phase 04) ⊃ whep-player.tsx
  ├─ stream-url-row.tsx + stream-config-summary.tsx
  └─ stream-events-log.tsx (backfill query + SSE append, ring 500 client-side)
```
`whep-player.tsx` props: `{ whepUrl, active }`. Effect: create PC → `addTransceiver('video',{direction:'recvonly'})` + audio → `createOffer` → `setLocalDescription` → POST SDP → answer → `setRemoteDescription` → `ontrack` → `videoRef.srcObject`. Cleanup: `pc.close()`, `srcObject=null`, DELETE resource URL from `Location` header if present. Retry with 2s backoff, max 3, then error state.

WHEP URL from `/api/system`: `${whepBase}/${path}/whep` (default `http://<publicHost>:8889`).

## Related code files
**Create**
- `web/src/features/streams/stream-form-dialog.tsx`, `use-stream-form.ts`, `source-type-toggle.tsx`, `video-source-fields.tsx`, `mode-toggle.tsx`, `encoding-fieldset.tsx`, `audio-mode-radio.tsx`, `external-publisher-fields.tsx`, `publish-url-panel.tsx`
- `web/src/features/streams/whep-player.tsx`, `stream-url-row.tsx`, `stream-config-summary.tsx`, `stream-events-log.tsx`, `stream-detail-header.tsx`
- `web/src/lib/slugify-path.ts`, `web/src/hooks/use-stream-events.ts`
- `server/src/whep/whep-proxy-plugin.ts` (fallback reverse proxy, feature-flagged by `WHEP_PROXY=1`)

**Modify**
- `web/src/routes/stream-detail-page.tsx` (stub → real), `web/src/features/streams/stream-card.tsx` (wire Edit + live thumb slot), `web/src/components/layout/app-header.tsx` (+ New Stream opens dialog)
- `web/src/hooks/use-streams.ts` (create/update/restart mutations)
- `server/src/app.ts` (register whep proxy when enabled), `server/src/config/env.ts` (`WHEP_PROXY`)
- `shared/src/stream-types.ts` (form input types reused by zod schema)

## Implementation steps
1. Install `react-hook-form` + `@hookform/resolvers` + `zod` (web). Define the form schema mirroring server `stream-validation.ts` — keep field names identical so server errors map 1:1.
2. `slugify-path.ts`: name → `[a-z0-9_-]` path; `use-stream-form.ts` keeps path synced until `pathTouched`.
3. `source-type-toggle.tsx` (segmented Tabs style) + conditional render of `video-source-fields` / `external-publisher-fields`.
4. `mode-toggle.tsx` + `encoding-fieldset.tsx`: disabled visual state when mode=copy per §5.4 + the exact ignored-settings note; unit suffixes as mono muted adornments; numeric inputs coerced, min/max validated (fps 1–120, bitrate 100–50000, gop 1–600, width/height 16–7680 even numbers).
5. `audio-mode-radio.tsx` (3-option row) + loop switch with help text about loop-boundary glitch in copy mode.
6. `external-publisher-fields.tsx` + `publish-url-panel.tsx`: cyan-tinted panel, mono URL built from `/api/system` + current path (live-updating as the user types the path), copy button, hint + info lines, optional auth inputs.
7. `stream-form-dialog.tsx`: Dialog 640px, title/description, footer Cancel/Create|Save; create → `POST`, edit → `PATCH`; running-stream edit warning + optional restart; dirty-close confirm; server `ApiError` → `setError` on matching field, otherwise error toast.
8. `whep-player.tsx` per §Architecture; states connecting/playing/no-signal/error; `<video muted playsInline autoPlay>`; unmute toggle; strict cleanup in effect return; `active=false` (status ≠ RUNNING) tears down immediately.
9. `server/src/whep/whep-proxy-plugin.ts`: when `WHEP_PROXY=1`, proxy `POST /whep/:path` (and DELETE) to `http://127.0.0.1:8889/:path/whep`, forwarding `application/sdp` bodies and the `Location` header. Web falls back to `/whep/...` when direct WHEP fails with a network/CORS error.
10. `stream-detail-header.tsx` + `stream-url-row.tsx` + `stream-config-summary.tsx` (mono value grid; external → "determined by publisher" for unknown fields).
11. `stream-events-log.tsx` + `use-stream-events.ts`: backfill `GET /api/streams/:id/events?limit=200`, append SSE `stream-event`, level colors §5.9, `HH:MM:SS.mmm LEVEL message`, auto-scroll pinned with "↓ latest" chip, empty state `— no events —`.
12. Assemble `stream-detail-page.tsx`; add live thumb into `stream-card` preview only for RUNNING cards (single shared player component, `active` gated) — cap concurrent card players at 4 to protect CPU.
13. Verify against `stream-create.html` and `stream-detail.html`; test both source types end-to-end.

## Todo list
- [x] Form deps + shared zod schema mirroring server
- [x] Path slug sync + source-type toggle + section swap
- [x] Mode toggle + disabled encoding fieldset + unit suffixes + numeric ranges
- [x] Audio radio + loop switch
- [x] External publisher fields + publish URL panel + optional auth
- [x] Create/edit dialog wiring, server-error field mapping, dirty confirm
- [x] `whep-player.tsx` (handshake, states, retry, teardown)
- [x] WHEP proxy fallback plugin + env flag + client fallback
- [x] Detail header/URL row/config summary
- [x] Events log w/ backfill + SSE append + auto-scroll
- [x] Card live-thumb gating (max 4 concurrent players)
- [x] Wireframe parity + end-to-end both source types

### Verification notes (2026-08-06, headless Chrome E2E against live backend)
- Create file/copy via modal → card → Start → RUNNING; §5.4 dimmed fieldset + ignored-settings note verified visually.
- Create file/transcode with custom encoding (15fps/800kbps/30gop/640×360/audio none) → persisted exactly via API.
- Invalid path `my path!` → inline regex error on blur (no request); duplicate path → server `PATH_TAKEN` mapped inline, dialog stays open.
- External variant: section swap, live publish-URL panel (§5.11), optional auth → Start → WAITING, `EXT`+`AUTH` chips, `awaiting publisher…` card.
- Detail page: header actions, config summary (copy → "source" values; external → "determined by publisher"), RTSP URL row, events log backfill + SSE append.
- WHEP: transcode stream renders real frames (video readyState 4, 640×360, currentTime advancing, screenshot `p05-detail-whep-playing.png`). Route change → `peer connection closed` in MediaMTX log, `/v3/webrtcsessions/list` = 0.
- **Known limitation:** copy-mode streams whose source H.264 has B-frames cannot preview over WebRTC — MediaMTX closes the session ("WebRTC doesn't support H264 streams with B-frames"). Player lands in error state with Retry; RTSP playback unaffected. Transcode output uses `-tune zerolatency` (bframes=0) so it always previews.
- `WHEP_PROXY=1` proxy verified: `POST :3000/whep/lobby-01` relays MediaMTX's response.
- Edit while STOPPED (mode copy→transcode, fps 12) persisted; edit while RUNNING shows restart warning + "Save & Restart" button; sourceType locked in edit.

## Success criteria
- Create a copy-mode file stream from the dialog → appears on dashboard → starts → WHEP preview renders video in Chrome and Firefox within ~3s.
- Switching mode to COPY visibly disables encoding fields (still visible, not focusable) and shows the ignored-settings note.
- Switching source type to EXTERNAL PUBLISHER swaps sections, shows a copyable publish URL that a separate ffmpeg can publish to → status WAITING → RUNNING with events logged.
- Invalid path (`my path!`) → inline field error, no request loop; duplicate path → inline uniqueness error from server.
- Leaving the detail page or stopping the stream closes the peer connection (verify `chrome://webrtc-internals` shows no lingering PC).
- Events log auto-scrolls, shows colored levels, and shows the empty state for a fresh stream.

## Risk assessment
| Risk | L×I | Mitigation |
|---|---|---|
| WHEP blocked by CORS from :3000 | M×M | `webrtcAllowOrigin:'*'` in generated config + `WHEP_PROXY` fallback path |
| ICE fails on non-localhost access (LAN) | M×M | Document `webrtcAdditionalHosts` in README; player error state offers RTSP URL copy instead |
| Autoplay blocked by browser policy | H×L | Always start muted + explicit unmute control |
| Many card players → CPU/GPU load | M×M | Cap 4 concurrent, pause off-screen via `IntersectionObserver` |
| Form/server validation drift | M×M | Single field-name contract + schema mirrored in `shared/`; covered by phase 06 tests |
| Edit while running silently no-ops | M×M | Explicit warning + Restart-on-save affordance |

**Rollback:** revert commit; dashboard from phase 04 remains fully usable (detail returns to stub).

## Next steps
Phase 06: automated tests, Docker Compose, docs, hardening pass.

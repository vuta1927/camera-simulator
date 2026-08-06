# Phase 04 — Frontend Shell, Dashboard & Video Library

## Context links
- `docs/design-guidelines.md` §2–§5.10 (BINDING), wireframes `docs/wireframe/dashboard.html`, `docs/wireframe/uploads.html`
- Phase 01 (tokens, shadcn), Phase 02 (`/api/videos`), Phase 03 (`/api/streams`, `/api/events`, `/api/system`)

## Overview
- **Priority:** P1 | **Status:** complete | **Effort:** 5h
- App shell + routing, SSE-driven live state, dashboard (stats row + stream grid + start/stop + copy URL), video library table w/ upload progress and delete protection. Create/edit form and detail page are phase 05.

## Key insights
- SSE is the source of truth for status; REST only seeds and mutates. Pattern: TanStack Query for fetch/mutate, SSE handler patches the query cache — avoids a bespoke store and avoids polling.
- `fetch` has no upload progress → the dropzone must use `XMLHttpRequest` for `POST /api/videos`.
- Status badge + `EXT` chip are used on dashboard, table and detail → build them once in `features/streams/` and import everywhere (DRY).
- Design mandates: status never color-only (always text label); machine values always JetBrains Mono; no card lift/scale on hover; all loop animations gated by `prefers-reduced-motion`.

## Requirements
**Functional**
- Routes: `/` dashboard · `/library` videos · `/streams/:id` detail (stub in this phase, filled in 05).
- Header: logo SVG (§4) + wordmark, nav (Streams / Library), LIVE/RECONNECTING… SSE indicator (§5.10), "+ New Stream" primary button (opens phase-05 dialog; stub handler here).
- Dashboard stats row: Total streams · Running · Errors · Active readers (stat token, mono numbers).
- Stream grid 1/2/3 cols (mobile/≥768/≥1280) with cards per §5.2: preview strip w/ viewfinder brackets, name + status badge, mono RTSP/publish URL + copy button, config chips (codec/res/fps/mode, `EXT` violet chip, `AUTH` chip), footer readers count + Start/Stop + detail link.
- Actions: Start/Stop (optimistic → reconciled by SSE), copy URL (icon→check + toast), delete via `AlertDialog` naming the stream.
- Empty states per §5.8; toasts per §5.6 (sonner).
- Library: dropzone + XHR progress bar, table per §5.7 (filename+icon, mono codec/res/duration/size right-aligned, usage chip), delete disabled + tooltip when in use, 409 surfaced as error toast.

**Non-functional**
- WCAG AA: keyboard reachable, `aria-label` on icon buttons, copy announced via live region, focus ring visible.
- SSE reconnect with backoff; UI never shows stale RUNNING after disconnect (>10s without heartbeat → indicator `RECONNECTING…`).
  - *As built:* server heartbeats every 15s, so a 10s watchdog would false-trigger every cycle. Watchdog is 35s (2 missed heartbeats + slack); a dead socket additionally flips the indicator instantly via `onerror`, and CLOSED sockets reopen with 2s→15s capped backoff.

## Architecture
```
app.tsx (RouterProvider + QueryClientProvider + SseProvider + Toaster)
  layout/app-shell.tsx → app-header.tsx → live-indicator.tsx
  routes/dashboard-page.tsx  → stats-row.tsx + stream-grid.tsx → stream-card.tsx
  routes/library-page.tsx    → upload-dropzone.tsx + video-table.tsx
  routes/stream-detail-page.tsx (stub → phase 05)

lib/api-client.ts   typed fetch wrapper (throws ApiError {code,message})
lib/sse-client.ts   EventSource + typed dispatch + backoff reconnect
hooks/use-sse-stream-state.ts  patches queryClient cache on 'snapshot'|'stream-state'
hooks/use-streams.ts / use-videos.ts  queries + mutations (start/stop/delete/upload)
```
Cache keys: `['streams']`, `['stream', id]`, `['videos']`, `['system']`, `['stream-events', id]`.

## Related code files
**Create**
- `web/src/app.tsx`, `web/src/routes/dashboard-page.tsx`, `routes/library-page.tsx`, `routes/stream-detail-page.tsx`
- `web/src/components/layout/app-shell.tsx`, `app-header.tsx`, `live-indicator.tsx`, `brand-logo.tsx`
- `web/src/components/ui/*` (shadcn: button, card, badge, dialog, alert-dialog, input, label, select, radio-group, tabs, table, tooltip, progress, sonner, dropdown-menu, skeleton)
- `web/src/features/streams/stream-status-badge.tsx`, `stream-config-chips.tsx`, `stream-card.tsx`, `stream-grid.tsx`, `stats-row.tsx`, `copy-url-field.tsx`, `stream-preview-frame.tsx`, `delete-stream-dialog.tsx`
- `web/src/features/videos/upload-dropzone.tsx`, `video-table.tsx`, `delete-video-dialog.tsx`
- `web/src/components/common/empty-state.tsx`
- `web/src/lib/api-client.ts`, `lib/sse-client.ts`, `lib/format.ts` (bytes, duration, bitrate, fps, timestamp)
- `web/src/hooks/use-streams.ts`, `use-videos.ts`, `use-sse-stream-state.ts`, `use-system-info.ts`

**Modify**
- `web/src/main.tsx` (providers), `web/src/index.css` (component-level keyframes/utilities: `pulse-ring`, blink, viewfinder brackets)
- `web/package.json` (react-router-dom, @tanstack/react-query, sonner, lucide-react, class-variance-authority, clsx, tailwind-merge)

## Implementation steps
1. Install deps; add shadcn components listed above; `main.tsx` wraps `QueryClientProvider` (staleTime 5s, retry 1) + `BrowserRouter` + `<Toaster position="bottom-right"/>`.
2. `lib/api-client.ts`: `apiGet/apiPost/apiPatch/apiDelete`, parses `{error:{code,message}}` → `ApiError`; base `/api`.
3. `lib/sse-client.ts` + `use-sse-stream-state.ts`: `EventSource('/api/events')`; on `snapshot` → `setQueryData(['streams'])` merged runtime; on `stream-state` → patch single; on `stream-event` → append to `['stream-events', id]`; on `system` → toast; heartbeat watchdog (>10s ⇒ status `reconnecting`); `onerror` → EventSource auto-reconnect + indicator state.
4. `app-shell` + `app-header` + `brand-logo` (inline SVG from §4) + `live-indicator` (mono LIVE + cyan pulsing dot / amber `RECONNECTING…`).
5. `stream-status-badge.tsx`: cva variants for RUNNING/STOPPED/ERROR/STARTING/WAITING per §5.1 incl. WAITING dashed-hollow treatment; always renders text label.
6. `stream-config-chips.tsx`: mono 11px chips, `COPY` cyan tint, `EXT` violet (`--chart-4`), `AUTH` neutral; max 4 + "+n".
7. `copy-url-field.tsx`: mono field on `--muted` + copy icon button, `navigator.clipboard` with `document.execCommand` fallback for non-secure contexts, icon→check 1.2s, toast, `aria-live` announce.
8. `stream-preview-frame.tsx`: 16:9 `--muted` surface, 2px cyan corner brackets; state slots — running (LIVE badge, phase 05 injects the player), stopped (camera-off icon), error (red tint + warning), waiting (hollow broadcast icon + blinking `awaiting publisher…`).
9. `stream-card.tsx`: compose the above; card click → detail, inner buttons `stopPropagation`; Start/Stop mutations with optimistic status `STARTING`/`STOPPED`, rollback + error toast on failure; kebab menu → Edit (phase 05) / Delete.
10. `stats-row.tsx` + `stream-grid.tsx` + `dashboard-page.tsx` (loading skeletons, empty state §5.8).
11. `upload-dropzone.tsx`: drag/drop + file picker, extension pre-check, `XMLHttpRequest` with `upload.onprogress` → `<Progress>`, cancel button aborts, on success `invalidateQueries(['videos'])` + toast; error codes mapped to human messages.
12. `video-table.tsx` + `library-page.tsx`: §5.7 layout, usage chip, delete disabled w/ tooltip when `usedByStreamCount > 0`, `AlertDialog` confirm otherwise.
13. `stream-detail-page.tsx` stub: header + status badge + "coming in phase 05" placeholder so routing/links work.
14. Verify against `docs/wireframe/dashboard.html` and `uploads.html` side-by-side; check keyboard tab order and reduced-motion.

## Todo list
- [x] Deps + shadcn components + providers
- [x] `api-client.ts` + `sse-client.ts` + cache-patching hook
- [x] App shell, header, logo, LIVE indicator
- [x] Status badge + config chips + copy field + preview frame primitives
- [x] Stream card (actions, optimistic start/stop, delete dialog)
- [x] Stats row + grid + dashboard page + empty/loading states
- [x] Upload dropzone w/ XHR progress + cancel
- [x] Video table + delete protection + library page
- [x] Detail route stub
- [x] Visual diff vs wireframes; a11y + reduced-motion pass

## Success criteria
- Dashboard renders all five status variants matching `dashboard.html` (incl. WAITING dashed and `EXT` chip).
- Start/Stop reflects within ~1s via SSE without manual refresh; killing the server flips indicator to `RECONNECTING…` and back on restart.
- Copy button puts a working `rtsp://` URL on the clipboard (verified by pasting into VLC).
- Uploading a 200 MB file shows monotonic progress; cancel aborts and leaves no row.
- Delete of an in-use video is blocked in UI (disabled + tooltip) and 409 is handled if forced via API.
- Keyboard-only: create/start/stop/copy/delete all reachable with visible cyan focus ring.

## Risk assessment
| Risk | L×I | Mitigation |
|---|---|---|
| Optimistic status fights SSE truth | M×M | SSE payload always wins on `stream-state`; optimistic value only bridges the gap |
| EventSource stuck "open" after network drop | M×M | Heartbeat watchdog forces `close()` + reconnect |
| Clipboard API unavailable on http://LAN-IP | M×L | `execCommand('copy')` fallback + select-on-click |
| Font loading FOUT | L×L | `display=swap` + fallback stacks already in tokens |
| Query cache/SSE double-render churn with many streams | L×M | Patch single entries, memoized card, keys by id |

**Rollback:** frontend-only phase — revert commit; backend unaffected.

## Next steps
Phase 05 adds the create/edit dialog, real detail page and WHEP player into `stream-preview-frame`.

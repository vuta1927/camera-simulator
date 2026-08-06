# Design Guidelines — RTSP Camera Simulator

Dev/testing tool for simulating IP camera RTSP streams. Users: developers & QA engineers testing NVR/VMS/CV systems.

**Visual direction:** "Control room / signal ops" — dark-mode-first technical dashboard. Precision over decoration. Restrained cyan signal accent on blue-black, monospace for machine data, viewfinder corner-bracket motif. NOT cyberpunk neon, NOT generic SaaS.

**Stack:** React + Vite + Tailwind + shadcn/ui. All tokens below are shadcn/ui-format CSS variables (HSL, space-separated).

---

## 1. Color System

### 1.1 Dark theme (default, `:root` / `.dark`)

```css
:root {
  --background: 219 33% 5%;          /* #090C12 blue-black app canvas */
  --foreground: 214 30% 92%;         /* #E4EAF2 primary text */

  --card: 216 27% 8%;                /* #0F141A panel/card surface */
  --card-foreground: 214 30% 92%;

  --popover: 216 27% 7%;             /* #0D1117 dropdowns, menus */
  --popover-foreground: 214 30% 92%;

  --primary: 187 86% 53%;            /* #22D3EE signal cyan — actions, links, focus */
  --primary-foreground: 219 33% 6%;  /* dark text on cyan */

  --secondary: 217 21% 14%;          /* #1C2330 secondary buttons, chips */
  --secondary-foreground: 214 25% 85%;

  --muted: 217 20% 12%;              /* #181E29 subtle fills, table stripes */
  --muted-foreground: 216 13% 62%;   /* #8A96A8 secondary text */

  --accent: 217 21% 16%;             /* #202836 hover fills */
  --accent-foreground: 214 30% 92%;

  --destructive: 0 72% 60%;          /* #EE4A4A stop/delete/error */
  --destructive-foreground: 0 0% 100%;

  --border: 217 20% 16%;             /* #212936 1px hairlines */
  --input: 217 20% 19%;              /* #272F3E input borders */
  --ring: 187 86% 53%;               /* focus ring = signal cyan */

  --radius: 0.5rem;

  /* Extended status tokens (register in tailwind.config as colors.status.*) */
  --status-running: 156 64% 51%;     /* #33D28F emerald */
  --status-stopped: 216 11% 56%;     /* #828D9D neutral gray */
  --status-error: 0 72% 60%;         /* #EE4A4A red (= destructive) */
  --status-starting: 41 92% 57%;     /* #F6B41F amber */
  --status-waiting: 187 86% 53%;     /* cyan — external path awaiting publisher (hollow/dashed treatment, see §5.1) */

  /* Chart / telemetry accents */
  --chart-1: 187 86% 53%;  /* cyan */
  --chart-2: 156 64% 51%;  /* emerald */
  --chart-3: 41 92% 57%;   /* amber */
  --chart-4: 259 80% 70%;  /* violet — secondary series */
  --chart-5: 0 72% 60%;    /* red */
}
```

### 1.2 Light theme (implemented, `.light`)

**Implemented (post-MVP #4):** `:root` stays dark by design; light mode toggles the `.light` class on `<html>`. A 3-state header control (`system → light → dark`) persists to `localStorage` (`camsim.theme`, see `web/src/lib/theme-storage.ts`); `system` follows `prefers-color-scheme` live; a pre-paint inline script in `index.html` prevents first-paint flash. The `.light` block additionally defines `--status-waiting` and `--chart-1..5` (darkened same-hue variants) plus `color-scheme: light` so native controls follow. Camera tooling convention remains dark-first — dark is the default on dark-OS machines.

```css
.light {
  --background: 216 33% 97%;         /* #F4F6FA */
  --foreground: 219 30% 12%;
  --card: 0 0% 100%;
  --card-foreground: 219 30% 12%;
  --popover: 0 0% 100%;
  --popover-foreground: 219 30% 12%;
  --primary: 190 90% 32%;            /* #089CB0 darkened cyan for 4.5:1 on white */
  --primary-foreground: 0 0% 100%;
  --secondary: 216 25% 92%;
  --secondary-foreground: 219 30% 18%;
  --muted: 216 25% 94%;
  --muted-foreground: 216 12% 42%;
  --accent: 216 30% 90%;
  --accent-foreground: 219 30% 12%;
  --destructive: 0 68% 46%;
  --destructive-foreground: 0 0% 100%;
  --border: 216 20% 86%;
  --input: 216 20% 80%;
  --ring: 190 90% 32%;
  --status-running: 156 72% 32%;
  --status-stopped: 216 11% 45%;
  --status-error: 0 68% 46%;
  --status-starting: 35 92% 38%;
}
```

### 1.3 Usage rules

- Cyan (`--primary`) is reserved for **interactive** elements + LIVE/signal indicators. Never use it for status semantics.
- Status colors carry semantics only: running=green, stopped=gray, error=red, starting=amber. Never rely on color alone — always pair with a label.
- Text on `--background`: foreground (contrast ~14:1), muted-foreground (~5:1). Never place `--muted-foreground` on `--accent` fills for body copy.
- Status colors on dark bg all pass 3:1 for large text/UI; for small text use them on tinted pill backgrounds (`hsl(var(--status-*) / 0.12)`) with the full-strength color as text — all pass 4.5:1 against the tint.
- Panel depth = surface steps + hairline borders, not shadows (see Elevation).

---

## 2. Typography

Three-family system. All families include Vietnamese subset on Google Fonts.

| Role | Font | Weights | Usage |
|---|---|---|---|
| Display | **Space Grotesk** | 500, 600, 700 | Page titles, card titles, stat numbers, wordmark |
| UI / Body | **IBM Plex Sans** | 400, 500, 600 | Body text, labels, buttons, forms, tables |
| Data | **JetBrains Mono** | 400, 500, 600 | rtsp:// URLs, codec/bitrate values, logs, timestamps, paths, IDs |

```css
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap');
```

```js
// tailwind.config
fontFamily: {
  display: ['"Space Grotesk"', 'sans-serif'],
  sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
  mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
}
```

### Type scale

| Token | Size / line | Font & weight | Use |
|---|---|---|---|
| display | 28/34px | Space Grotesk 700, tracking -0.02em | Page H1 |
| title | 20/28px | Space Grotesk 600 | Section/modal titles |
| card-title | 16/24px | Space Grotesk 600 | Stream card names |
| body | 14/22px | IBM Plex Sans 400 | Default UI text |
| body-strong | 14/22px | IBM Plex Sans 600 | Emphasized values |
| small | 13/20px | IBM Plex Sans 400 | Help text, table cells |
| label | 12/16px | IBM Plex Sans 500, uppercase, tracking +0.08em | Form labels, column heads, overlines |
| data | 13/20px | JetBrains Mono 400 | URLs, config values |
| data-sm | 12/18px | JetBrains Mono 400 | Log lines, chips, timestamps |
| stat | 30/36px | Space Grotesk 700 | Dashboard stat numbers (tabular feel) |

Rules: machine-readable values (URLs, codecs, fps, bitrate, GOP, durations, sizes, timestamps) are ALWAYS mono. Human labels always Plex Sans. Never set paragraphs in mono.

---

## 3. Spacing, Radius, Elevation

### Spacing
4px base grid. Common steps: 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 / 64.
- Card padding: 16px (compact) / 20px (default)
- Page gutter: 24px desktop, 16px mobile; max content width 1280px centered
- Grid gap: 16px (cards), 24px (page sections)
- Form field vertical rhythm: 20px between fields, 8px label→input

### Border radius
- `--radius: 0.5rem` (8px) — cards, modals, inputs, preview surfaces
- 6px (`calc(var(--radius) - 2px)`) — buttons, chips, menu items
- 9999px — status pills, badges, dots
- 0px — log panel lines, table rows

### Elevation
Dark UI: depth via surface color + border, minimal shadow.

| Level | Recipe | Use |
|---|---|---|
| 0 canvas | `--background` | App shell |
| 1 panel | `--card` + 1px `--border` | Cards, tables, stat tiles |
| 2 raised | `--popover` + 1px `--border` + `0 4px 16px hsl(220 40% 2% / .5)` | Dropdowns, popovers |
| 3 overlay | `--popover` + 1px `--border` + `0 16px 48px hsl(220 40% 2% / .6)`; backdrop `hsl(219 33% 3% / .7)` | Modals, drawers |

Hover on interactive cards: border shifts to `--input` + faint cyan top hairline (`inset 0 1px 0 hsl(var(--primary)/.25)`). No lift/scale.

---

## 4. Logo

Camera body + lens + broadcast arcs. Inline SVG, currentColor-friendly. Wordmark: "CamSim" in Space Grotesk 700 + mono overline "RTSP SIMULATOR".

```html
<svg width="28" height="28" viewBox="0 0 32 32" fill="none" role="img" aria-label="CamSim logo">
  <rect x="1.5" y="6.5" width="21" height="19" rx="5" stroke="#22D3EE" stroke-width="2"/>
  <circle cx="12" cy="16" r="4.5" stroke="#22D3EE" stroke-width="2"/>
  <circle cx="12" cy="16" r="1.5" fill="#22D3EE"/>
  <path d="M26 10.5a8.5 8.5 0 0 1 0 11" stroke="#22D3EE" stroke-width="2" stroke-linecap="round"/>
  <path d="M23.5 13.5a5 5 0 0 1 0 5" stroke="#22D3EE" stroke-width="2" stroke-linecap="round"/>
</svg>
```

Monochrome variant: replace `#22D3EE` with `currentColor`. Min size 20px. Clear space = lens radius.

---

## 5. Component Patterns (shadcn/ui mapping)

### 5.1 Status badge (`<Badge>` variants)
Pill: 9999px radius, 12px mono uppercase text, 8px dot, tinted bg `hsl(var(--status-*)/.12)`, 1px border `hsl(var(--status-*)/.3)`, text = full status color.

| Status | Dot | Animation |
|---|---|---|
| RUNNING | `--status-running` | dot pulse: soft expanding ring, 2s ease-out infinite |
| STOPPED | `--status-stopped` | none |
| ERROR | `--status-error` | none (static red; optional 1× shake on transition) |
| STARTING | `--status-starting` | dot blink: opacity .4↔1, 1s infinite |
| WAITING | hollow `--status-waiting` ring | dot blink slow: opacity .4↔1, 1.6s infinite |

**WAITING** (external-publisher streams only — path is live, no publisher connected yet): visually distinct "outline" treatment — **dashed** 1px border `hsl(var(--status-waiting)/.5)`, **transparent** bg (no tint), text cyan, dot is a hollow 1.5px ring (no fill). Cyan here is the permitted "awaiting signal" semantic, not an action color; the dashed/hollow style keeps it from being confused with LIVE/interactive cyan.

```css
@keyframes pulse-ring { 0% {box-shadow: 0 0 0 0 hsl(var(--status-running)/.5);} 70% {box-shadow: 0 0 0 6px transparent;} 100% {box-shadow: 0 0 0 0 transparent;} }
@media (prefers-reduced-motion: reduce) { .status-dot { animation: none !important; } }
```

### 5.2 Stream card (`<Card>`)
Structure top→bottom:
1. **Preview strip** — 16:9, `--muted` bg, viewfinder corner brackets (2px cyan L-shapes, 12px legs, 8px inset). Running: WebRTC thumb/placeholder + `● LIVE` mono badge top-right. Stopped: camera-off icon centered. Error: red-tinted overlay + warning icon.
2. **Header row** — card-title name (truncate) + status badge right.
3. **URL row** — mono data-sm rtsp:// path in `--muted` field + copy icon button (feedback: icon→check + "Copied" toast).
4. **Config chips** — mono 11px chips: codec, resolution, fps, mode (`COPY` chip gets cyan tint). External-publisher streams show an **`EXT` chip** (violet tint, see §5.11) in place of the mode chip; codec/res/fps chips appear only once detected from the publisher. Max 4, overflow "+n".
5. **Footer** — readers count left (eye icon + mono number); actions right: Start (primary) / Stop (destructive-outline), detail link, kebab menu.

Grid: 1 col mobile / 2 col ≥768 / 3 col ≥1280. Entire preview+header clickable → detail; inner buttons `stopPropagation`.

### 5.3 Buttons (`<Button>`)
- **primary**: cyan bg, dark text, hover brightness ↑8%. "New Stream", "Create", "Start".
- **destructive / destructive-outline**: red. "Stop" = outline (frequent, non-catastrophic); "Delete" = solid, confirm via AlertDialog.
- **secondary**: `--secondary` bg. "Cancel", "Restart".
- **ghost**: transparent, hover `--accent`. Icon buttons, table row actions.
- Heights: sm 32 / default 36 / lg 40px. Focus: 2px ring `--ring`, 2px offset. Icon buttons ≥ 36×36 (44px touch on mobile).

### 5.4 Forms (`<Form>`, `<Input>`, `<Select>`, `<RadioGroup>`, `<Tabs>`)
- **Source type** = segmented toggle at the very top of the create/edit form: `VIDEO FILE` | `EXTERNAL PUBLISHER`. Switching swaps the lower form sections (see §5.11) — name/path fields and footer stay constant for layout stability.
- Labels: label token, above field, 8px gap. Help text: small muted below.
- Inputs: 36px, `--card` bg, 1px `--input` border, focus ring cyan. Path/URL inputs use mono.
- Mode = segmented toggle (Tabs style): `COPY` | `TRANSCODE` with one-line explainer below.
- **Copy mode disables encoding fieldset** (codec/fps/bitrate/resolution/GOP): `opacity: 0.45`, `pointer-events: none`, `aria-disabled`, plus note "Encoding settings are ignored in copy mode — the source stream is repackaged as-is." Never hide the fields (layout stability, discoverability).
- Audio: 3-option radio row — Copy / AAC transcode / None.
- Validation: red border + small red message below field, icon prefix. Validate on blur, revalidate on change.
- Units rendered as input suffixes (mono, muted): `fps`, `kbps`, `frames`.

### 5.5 Modals (`<Dialog>`)
Width 560px (create form 640px), radius 8px, padding 24px. Title: title token + one-line muted description. Footer right-aligned: Cancel (secondary) + primary. Backdrop `hsl(219 33% 3%/.7)`. Esc + backdrop click close (with dirty-form confirm). Destructive confirms use `<AlertDialog>` naming the resource: "Delete stream cam-lobby-01?".

### 5.6 Toasts (`<Sonner>`, bottom-right)
Popover surface, 1px border, left 3px accent bar in semantic color. Title body-strong + optional mono detail line. Success 4s auto-dismiss; error persists with retry action. Events: URL copied, stream started/stopped, upload complete, stream error (with "View logs" action).

### 5.7 Tables (`<Table>` — uploads library)
Column heads: label token muted. Rows 48px, hairline separators, hover `--accent`. Filename cell: file icon + name (body-strong) + mono metadata. Numeric/size/duration columns right-aligned mono. Usage indicator: "n streams" chip — cyan tint when >0 (delete disabled + tooltip "In use by n streams"), muted when 0.

### 5.8 Empty states
Centered in panel, max-w 360px: outlined motif icon (48px, muted, e.g. logo mono variant), title (card-title), one supporting line (small muted), primary CTA.
- No streams: "No streams yet" / "Create your first simulated camera stream." / [+ New Stream]
- No uploads: "Library is empty" / "Upload a video file to use as a stream source." / [Upload video]
- No logs: single muted mono line "— no events —"

### 5.9 Logs/events panel
`--popover` bg (darkest), data-sm mono, 8px row padding, no radius on lines. Format: `HH:MM:SS.mmm  LEVEL  message`. Level colors: INFO muted / WARN amber / ERROR red / OK green. Auto-scroll pinned to bottom with "↓ latest" jump chip when scrolled up.

### 5.10 Live/SSE indicator
Header, right side: mono `LIVE` + pulsing cyan dot when SSE connected; `RECONNECTING…` amber blink when dropped. This is connection state — distinct from stream status colors.

### 5.11 External publisher (relay) patterns
Streams with source type **External publisher** expose an RTSP path on MediaMTX; a third party (ffmpeg/OBS/GStreamer/encoder) pushes video into it. No uploaded file, no server-side encoding.

- **`EXT` chip** — mono 11px chip, violet tint from `--chart-4`: bg `hsl(var(--chart-4)/.1)`, border `hsl(var(--chart-4)/.3)`, text `hsl(var(--chart-4))`. Replaces the `COPY`/`TRANSCODE` mode chip everywhere chips appear (cards, detail, tables). Violet = "externally sourced", never used for status.
- **Lifecycle → status mapping**: created/started but no publisher → `WAITING` (§5.1); publisher connected & frames flowing → `RUNNING` (badge identical to file streams; the `EXT` chip carries the distinction); publisher rejected/kicked → `ERROR`.
- **Source-type toggle (create form)**: segmented control, first field of the form. `VIDEO FILE` shows source select + dropzone + mode + encoding + audio + loop. `EXTERNAL PUBLISHER` replaces ALL of those with the publish-URL panel + optional publish auth. Sections are swapped (not stacked-disabled) because they are mutually exclusive concepts, unlike copy/transcode where the fields still exist.
- **Publish URL panel**: cyan-tinted info panel (bg `hsl(var(--primary)/.05)`, border `hsl(var(--primary)/.3)`, radius 8px, padding 16px). Contains: label "PUBLISH URL"; mono URL `rtsp://{host}:{port}/{path}` in a muted field + copy button; hint line "Point your encoder — ffmpeg, OBS, GStreamer — at this URL and start publishing."; info note "Codec, resolution, frame rate and bitrate are determined by the publisher — nothing is re-encoded on this server."
- **Publish auth (optional)**: username + password inputs below the panel, label suffixed `— optional`, help text "Leave empty to allow any publisher." When set, cards/detail may show a mono `AUTH` chip (neutral secondary tint).
- **Card variant (waiting)**: preview area shows hollow broadcast icon + blinking mono `awaiting publisher…` in cyan; URL row shows the publish URL (that's what the user needs to copy at this stage); Stop remains available (deactivates the path).

---

## 6. Motion

- Durations: 120ms (hover/press), 200ms (modal/toast in), 150ms (out). Ease: `cubic-bezier(.2,.8,.4,1)`.
- Allowed: status dot pulse/blink, fades, toast slide-up, copy-check morph. Banned: parallax, card lift/scale, skeleton shimmer >1 screen.
- All looping animation gated behind `prefers-reduced-motion`.

## 7. Accessibility

- WCAG 2.1 AA. Status = color + text label always. Copy buttons: `aria-label="Copy RTSP URL"` + live-region announce.
- Full keyboard support; visible cyan focus ring everywhere; modal focus trap + return focus.
- Touch targets ≥44px mobile. Preview player placeholder has `aria-label` describing stream state.
- Vietnamese diacritics verified across all three families (all ship `vietnamese` subset).

## 8. Wireframes

High-fidelity static mockups (self-contained, Tailwind CDN) in `./docs/wireframe/`:
- `dashboard.html` — stream grid (incl. external WAITING + RECEIVING variants), stats row, header
- `stream-create.html` — create/edit modal, both source-type variants: Video file (copy mode active, encoding fieldset disabled) and External publisher (publish URL panel + optional auth)
- `stream-detail.html` — preview, RTSP URL, config summary, logs
- `uploads.html` — video library table, dropzone, usage indicators

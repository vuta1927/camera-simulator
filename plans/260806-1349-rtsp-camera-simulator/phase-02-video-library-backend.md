# Phase 02 — Video Library Backend

## Context links
- Phase 01 (schema `videos`, `env.ts`, `media/ffmpeg-binaries.ts`)
- `plans/reports/researcher-260806-1328-ffmpeg-rtsp.md` §8 (ffprobe JSON)
- `docs/design-guidelines.md` §5.7 (table columns the API must feed)

## Overview
- **Priority:** P1 | **Status:** complete | **Effort:** 3h
- Upload (streamed to disk), validate + probe, list, delete with in-use protection. No UI yet.

## Key insights
- Stream to disk **first**, probe **after** — never buffer a 2 GB file in memory (`@fastify/multipart` with `file.toBuffer()` is the trap; use `pipeline(part.file, createWriteStream)`).
- ffprobe is the validator: no video stream → reject. Cheaper and more honest than mime sniffing.
- Two-stage write (`data/tmp/<id>.part` → `data/uploads/<id><ext>`) makes failed/aborted uploads self-cleaning.
- `fps` comes as `r_frame_rate: "30000/1001"` → must be parsed to a number, not stored raw.

## Requirements
**Functional**
- `POST /api/videos` multipart, single field `file`. Accept `.mp4 .mkv .mov .avi`. 201 → `VideoDto`.
- `GET /api/videos` → `VideoDto[]` incl. `usedByStreamCount`.
- `GET /api/videos/:id` → `VideoDto` (404 if missing).
- `DELETE /api/videos/:id` → 204; **409** `{ code: 'VIDEO_IN_USE', streams: [{id,name}] }` if referenced by any stream.
- Rejections: 400 `UNSUPPORTED_EXTENSION` / `NOT_A_VIDEO` / `PROBE_FAILED`; 413 `FILE_TOO_LARGE` (`MAX_UPLOAD_BYTES`).

**Non-functional**
- Partial files never leak into `data/uploads/`. Aborted request → temp removed.
- ffprobe call bounded by 15s timeout.

## Architecture
```
POST /api/videos → upload-handler.ts
   part.file ──pipeline──► data/tmp/<id>.part   (limits.fileSize → truncated flag)
        │ truncated? → unlink + 413
        └─► ffprobe-metadata.ts (spawn ffprobe -v quiet -print_format json -show_streams -show_format)
                 │ no video stream / exit≠0 → unlink + 400
                 └─► rename → data/uploads/<id><ext> → videos.insert → 201 VideoDto
```
`video-service.ts` owns DB access + `usedByStreamCount` (join on `streams.video_id`) + delete (unlink file inside same try; DB row removed only after unlink succeeds or file already absent).

**VideoDto**: `{ id, originalName, sizeBytes, durationSec, videoCodec, audioCodec|null, width, height, fps, bitrateKbps, createdAt, usedByStreamCount }`.

## Related code files
**Create**
- `server/src/videos/video-routes.ts` (route defs + zod validation)
- `server/src/videos/upload-handler.ts` (multipart → disk → probe → insert)
- `server/src/videos/video-service.ts` (CRUD, in-use check, file deletion)
- `server/src/media/ffprobe-metadata.ts` (`probeVideo(path) → VideoProbe`, incl. `parseFrameRate`)
- `server/src/utils/file-paths.ts` (`uploadsDir`, `tmpDir`, `ensureDirs`, safe extension allowlist)
- `server/src/utils/http-errors.ts` (`AppError(code, status, message, details?)`)

**Modify**
- `server/src/app.ts` — register `@fastify/multipart` (limits from env) + `videoRoutes`
- `server/src/index.ts` — `ensureDirs()` at boot; sweep stale `data/tmp/*` older than 1h
- `shared/src/video-types.ts` — `VideoDto`, `VideoProbe`

## Implementation steps
1. `utils/http-errors.ts` + wire into the fastify error handler from phase 01 (`AppError` → `{ error: { code, message, details } }`, unknown → 500 + logged stack).
2. `utils/file-paths.ts`: `ALLOWED_EXTENSIONS = ['.mp4','.mkv','.mov','.avi']`, `ensureDirs()`, `sanitizeExtension(name)`, `sweepTmp(maxAgeMs)`.
3. `media/ffprobe-metadata.ts`: spawn ffprobe with `['-v','quiet','-print_format','json','-show_streams','-show_format', path]`; collect stdout; 15s timeout → kill + throw; parse: video stream (`codec_type==='video'`) required → `{ videoCodec, width, height, fps: parseFrameRate(r_frame_rate), durationSec: Number(format.duration), bitrateKbps: Math.round(Number(format.bit_rate)/1000), audioCodec }`. Guard NaN/absent fields → 0/null. Pure `parseFrameRate` exported for tests.
4. `videos/upload-handler.ts`: `req.file()`; validate extension before consuming; `pipeline(part.file, createWriteStream(tmp))`; check `part.file.truncated` → unlink + 413; probe; on any failure unlink tmp and rethrow; `rename` to uploads; insert row; return DTO.
5. `videos/video-service.ts`: `list()` (left join count over streams), `getById`, `remove(id)` → in-use check → 409 with offending stream names, else unlink (ignore ENOENT) + delete row.
6. `videos/video-routes.ts`: register the four routes under `/api/videos`, zod param validation, consistent DTO mapping (single `toVideoDto` helper — DRY).
7. Manual verification with `curl -F file=@sample.mp4`.

## Todo list
- [x] `http-errors.ts` + error handler wiring
- [x] `file-paths.ts` (dirs, extension allowlist, tmp sweep)
- [x] `ffprobe-metadata.ts` + `parseFrameRate`
- [x] `upload-handler.ts` streamed upload w/ tmp→final promotion
- [x] `video-service.ts` list/get/delete + in-use guard
- [x] `video-routes.ts` + multipart registration
- [x] Boot: `ensureDirs()` + stale tmp sweep
- [x] Manual curl upload/list/delete verified

## Success criteria
- 200 MB mp4 uploads with flat server RSS (no full-file buffering).
- Renaming a `.txt` to `.mp4` and uploading → 400 `NOT_A_VIDEO`, nothing left in `data/`.
- Aborting an upload mid-flight leaves no file in `data/uploads/` and no DB row.
- `DELETE` of a video referenced by a stream → 409 listing stream names; file still on disk.
- Probed metadata matches `ffprobe` run by hand (codec, WxH, fps, duration ±0.1s).

## Risk assessment
| Risk | L×I | Mitigation |
|---|---|---|
| Windows `rename` fails across volumes if DATA_DIR on another drive | L×M | tmp dir lives inside `DATA_DIR` → same volume by construction |
| ffprobe hangs on corrupt file | M×M | 15s timeout + `killTree` |
| Disk fills up during upload | L×H | `MAX_UPLOAD_BYTES` limit + ENOSPC mapped to 507 with clear message |
| Unicode/space filenames break path handling | M×L | Store as `<id><ext>`; original name kept only as DB text |

**Rollback:** revert phase commit; `data/uploads/` files become orphans — documented cleanup: delete dir (dev tool, no prod data).

## Implementation notes
- `shared/src/video-types.ts`: `VideoDto` already existed from phase 01 w/ field `usageCount` — renamed to `usedByStreamCount` to match this phase's spec (and phase 04's reference); no other consumers existed yet, so no migration needed.
- `shared/src/api-types.ts` (not in original file-ownership list, minor addition): added optional `details?: unknown` to `ApiErrorResponse.error` so `AppError`'s `details` (e.g. `VIDEO_IN_USE`'s `streams` list) can round-trip through the existing error envelope — additive, no breaking change.
- `app.ts` error handler extended (not rewritten) to special-case `ZodError` (→ 400 `VALIDATION_ERROR`) and `AppError` (uses its own `statusCode`/`code`/`details`); falls through to prior `FastifyError` handling otherwise.
- `ffprobe-metadata.ts` resolves the ffprobe path via `verifyBinaries()` (phase 01) rather than duplicating path resolution — DRY.
- Smoke-tested end-to-end (isolated `DATA_DIR`, real ffmpeg-generated mp4): upload → probe metadata (h264/aac 320x240@25fps) → list → get → 409 `VIDEO_IN_USE` w/ stream names (file untouched) → 204 delete after unreferencing → file removed from `uploads/` → 404 on re-delete → `.txt`-disguised and garbage-`.mp4` uploads both rejected 400 with nothing left in `tmp/`.

## Next steps
Phase 03 consumes `video-service` (source selection + copy-mode codec compatibility warning).

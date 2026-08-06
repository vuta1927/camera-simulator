import { z } from 'zod';
import { PRESET_VALUES } from '@shared/stream-types';
import { AppError } from '../utils/http-errors';
import { isPreviewPath, WHEP_PREVIEW_SUFFIX } from './whep-preview-path';

/** MediaMTX path-name constraint, also enforced as the regex-safety guarantee for `publish-auth-sync`. */
export const PATH_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const nameSchema = z.string().trim().min(1).max(120);
const pathSchema = z
  .string()
  .regex(PATH_RE, 'Path must match ^[a-zA-Z0-9_-]{1,64}$')
  // A stream named `cam1-preview` would collide with `cam1`'s WHEP preview publish.
  .refine((p) => !isPreviewPath(p), `Path must not end with "${WHEP_PREVIEW_SUFFIX}" (reserved for WHEP preview streams)`);

/**
 * `preset` was a free-form string (`z.string().min(1)`) reaching ffmpeg
 * argv directly — no shell injection risk (array `spawn`, never a shell),
 * but any typo burned 5 crash-retry cycles into ERROR for a mistake Zod
 * should catch at the API boundary (review finding M4). `PRESET_VALUES`
 * lives in `@shared/stream-types` so the web form's `<select>` options stay
 * in lockstep with what the server actually accepts.
 */
const presetSchema = z.enum(PRESET_VALUES);

const fileStreamSchema = z.object({
  sourceType: z.literal('file'),
  name: nameSchema,
  path: pathSchema,
  videoId: z.string().min(1),
  mode: z.enum(['copy', 'transcode']).default('copy'),
  videoCodec: z.enum(['h264', 'h265']).default('h264'),
  fps: z.number().positive().max(120).default(25),
  bitrateKbps: z.number().int().positive().default(2500),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  gop: z.number().int().positive().default(50),
  preset: presetSchema.default('veryfast'),
  audioMode: z.enum(['copy', 'aac', 'none']).default('copy'),
  audioBitrateKbps: z.number().int().positive().optional(),
  loop: z.boolean().default(true),
  runOnDemand: z.boolean().default(false),
  whepPreviewTranscode: z.boolean().default(false),
});

const externalStreamSchema = z.object({
  sourceType: z.literal('external'),
  name: nameSchema,
  path: pathSchema,
  // Present only so a client sending it gets a clear 400 instead of silent stripping —
  // an external stream is already lazy by nature (nothing to spawn).
  runOnDemand: z.literal(false).optional().default(false),
  whepPreviewTranscode: z.boolean().default(false),
  publishUser: z.string().min(1).max(64).optional(),
  publishPass: z.string().min(1).max(200).optional(),
});

const streamUnion = z.discriminatedUnion('sourceType', [fileStreamSchema, externalStreamSchema]);

/** `POST /api/streams` body validation. Defaults applied here are the single source of truth. */
export const createStreamSchema = streamUnion.superRefine((data, ctx) => {
  if (data.sourceType === 'external' && (data.publishUser === undefined) !== (data.publishPass === undefined)) {
    ctx.addIssue({
      code: 'custom',
      message: 'publishUser and publishPass must be provided together',
      path: ['publishPass'],
    });
  }
  // A transcoded file stream is already WebRTC-friendly — a second preview transcode is pure waste.
  if (data.sourceType === 'file' && data.mode === 'transcode' && data.whepPreviewTranscode) {
    ctx.addIssue({
      code: 'custom',
      message: 'Preview transcode is only for copy-mode or external streams',
      path: ['whepPreviewTranscode'],
    });
  }
});

/**
 * `PATCH /api/streams/:id` body validation, split by the *existing* row's
 * `sourceType` (immutable — never itself patchable, never accepted here).
 *
 * A single flat schema previously accepted `publishUser`/`publishPass` on
 * *any* patch regardless of source type: setting them on a file stream was
 * silently accepted, `syncPublishAuth` then dropped that stream's path from
 * the anonymous allow-list even though its ffmpeg process publishes with no
 * credentials — next crash-restart 401-loops it straight to ERROR
 * (review finding H2). File-stream patches now reject those fields outright
 * (`.strict()` + no auth keys defined → Zod "unrecognized key" → 400).
 *
 * External-stream patches keep publish-auth optional but add a third state
 * beyond "untouched" (both omitted) and "set" (both non-empty strings):
 * explicit `null` on both clears existing auth — previously impossible
 * without deleting and recreating the stream.
 */
const filePatchSchema = z
  .object({
    name: nameSchema.optional(),
    path: pathSchema.optional(),
    videoId: z.string().min(1).optional(),
    mode: z.enum(['copy', 'transcode']).optional(),
    videoCodec: z.enum(['h264', 'h265']).optional(),
    fps: z.number().positive().max(120).optional(),
    bitrateKbps: z.number().int().positive().optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    gop: z.number().int().positive().optional(),
    preset: presetSchema.optional(),
    audioMode: z.enum(['copy', 'aac', 'none']).optional(),
    audioBitrateKbps: z.number().int().positive().optional(),
    loop: z.boolean().optional(),
    runOnDemand: z.boolean().optional(),
    whepPreviewTranscode: z.boolean().optional(),
  })
  .strict();

/** Untouched (both omitted), cleared (both `null`), or set together (both non-empty strings) — anything else is invalid. */
function authFieldsConsistent(publishUser: string | null | undefined, publishPass: string | null | undefined): boolean {
  if (publishUser === undefined && publishPass === undefined) return true;
  if (publishUser === null && publishPass === null) return true;
  return typeof publishUser === 'string' && publishUser.length > 0 && typeof publishPass === 'string' && publishPass.length > 0;
}

const externalPatchSchema = z
  .object({
    name: nameSchema.optional(),
    path: pathSchema.optional(),
    whepPreviewTranscode: z.boolean().optional(),
    publishUser: z.string().min(1).max(64).nullable().optional(),
    publishPass: z.string().min(1).max(200).nullable().optional(),
  })
  .strict()
  .refine((data) => authFieldsConsistent(data.publishUser, data.publishPass), {
    message: 'publishUser and publishPass must be provided together (both set, or both null to clear)',
    path: ['publishPass'],
  });

export type FilePatchInput = z.infer<typeof filePatchSchema>;
export type ExternalPatchInput = z.infer<typeof externalPatchSchema>;
export type PatchInput = FilePatchInput | ExternalPatchInput;

/**
 * Two distinctly-typed parse functions (rather than one returning the union)
 * so callers that already branched on `sourceType` get a properly narrowed
 * return type back, with no cast needed at the call site.
 */
export function parseFilePatchInput(input: unknown): FilePatchInput {
  return filePatchSchema.parse(input);
}

export function parseExternalPatchInput(input: unknown): ExternalPatchInput {
  return externalPatchSchema.parse(input);
}

const COPY_COMPATIBLE_CODECS = new Set(['h264', 'hevc', 'h265']);

/**
 * Rejects copy-mode requests against a non-H.264/H.265 source with a 400
 * hinting at transcode mode, per the plan's "Validation" requirement.
 * Accepts anything with a `videoCodec` string — both the public `VideoDto`
 * and the raw DB `Video` row satisfy this.
 */
export function assertCopyCompatible(video: { videoCodec: string }): void {
  const codec = video.videoCodec.toLowerCase();
  if (!COPY_COMPATIBLE_CODECS.has(codec)) {
    throw new AppError(
      'COPY_INCOMPATIBLE',
      400,
      `Copy mode requires an H.264/H.265 source (detected "${video.videoCodec}"). Use transcode mode instead.`,
      { videoCodec: video.videoCodec },
    );
  }
}

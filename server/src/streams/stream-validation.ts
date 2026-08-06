import { z } from 'zod';
import { AppError } from '../utils/http-errors';

/** MediaMTX path-name constraint, also enforced as the regex-safety guarantee for `publish-auth-sync`. */
export const PATH_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const nameSchema = z.string().trim().min(1).max(120);
const pathSchema = z.string().regex(PATH_RE, 'Path must match ^[a-zA-Z0-9_-]{1,64}$');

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
  preset: z.string().min(1).default('veryfast'),
  audioMode: z.enum(['copy', 'aac', 'none']).default('copy'),
  audioBitrateKbps: z.number().int().positive().optional(),
  loop: z.boolean().default(true),
});

const externalStreamSchema = z.object({
  sourceType: z.literal('external'),
  name: nameSchema,
  path: pathSchema,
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
});

/** `PATCH /api/streams/:id` body validation — `sourceType` is immutable and intentionally absent here. */
export const patchStreamSchema = z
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
    preset: z.string().min(1).optional(),
    audioMode: z.enum(['copy', 'aac', 'none']).optional(),
    audioBitrateKbps: z.number().int().positive().optional(),
    loop: z.boolean().optional(),
    publishUser: z.string().min(1).max(64).optional(),
    publishPass: z.string().min(1).max(200).optional(),
  })
  .refine((data) => (data.publishUser === undefined) === (data.publishPass === undefined), {
    message: 'publishUser and publishPass must be provided together',
    path: ['publishPass'],
  });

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

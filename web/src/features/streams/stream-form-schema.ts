import { z } from 'zod';
import type { CreateStreamInput, PatchStreamInput, StreamDto } from '@shared/stream-types';

/** Mirrors server PATH_RE in stream-validation.ts — keep in lockstep. */
export const PATH_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const requiredNumber = (message: string) =>
  z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : Number(v)), z.number({ error: message }));

const optionalNumber = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().optional(),
);

/**
 * Client-side schema mirroring server `stream-validation.ts` — identical field
 * names so 400 responses map 1:1 onto form fields. Encoding constraints only
 * apply to file/transcode; copy mode ignores (and never blocks on) them.
 */
export const streamFormSchema = z
  .object({
    sourceType: z.enum(['file', 'external']),
    name: z.string().trim().min(1, 'Name is required').max(120, 'Max 120 characters'),
    path: z
      .string()
      .min(1, 'Path is required')
      .regex(PATH_RE, 'Only letters, digits, "_" and "-" (max 64)'),
    // — video file branch —
    videoId: z.string().optional(),
    mode: z.enum(['copy', 'transcode']),
    videoCodec: z.enum(['h264', 'h265']),
    fps: requiredNumber('Frame rate is required').pipe(
      z.number().min(1, 'Min 1 fps').max(120, 'Max 120 fps'),
    ),
    bitrateKbps: requiredNumber('Bitrate is required').pipe(
      z.number().int('Whole number').min(100, 'Min 100 kbps').max(50000, 'Max 50000 kbps'),
    ),
    width: optionalNumber.pipe(
      z.number().int('Whole number').min(16, 'Min 16').max(7680, 'Max 7680').multipleOf(2, 'Must be even').optional(),
    ),
    height: optionalNumber.pipe(
      z.number().int('Whole number').min(16, 'Min 16').max(7680, 'Max 7680').multipleOf(2, 'Must be even').optional(),
    ),
    gop: requiredNumber('GOP size is required').pipe(
      z.number().int('Whole number').min(1, 'Min 1 frame').max(600, 'Max 600 frames'),
    ),
    preset: z.string().min(1),
    audioMode: z.enum(['copy', 'aac', 'none']),
    loop: z.boolean(),
    // — external publisher branch —
    publishUser: z.string().max(64, 'Max 64 characters').optional(),
    publishPass: z.string().max(200, 'Max 200 characters').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.sourceType === 'file' && !data.videoId) {
      ctx.addIssue({ code: 'custom', path: ['videoId'], message: 'Select a source video' });
    }
    if (data.sourceType === 'file' && (data.width === undefined) !== (data.height === undefined)) {
      const missing = data.width === undefined ? 'width' : 'height';
      ctx.addIssue({ code: 'custom', path: [missing], message: 'Set both width and height, or neither' });
    }
    if (data.sourceType === 'external' && Boolean(data.publishUser) !== Boolean(data.publishPass)) {
      const missing = data.publishUser ? 'publishPass' : 'publishUser';
      ctx.addIssue({ code: 'custom', path: [missing], message: 'Username and password go together' });
    }
  });

/** Raw form field values (pre-coercion — numeric inputs may hold strings). */
export type StreamFormValues = z.input<typeof streamFormSchema>;
/** Validated + coerced values as delivered to `handleSubmit`. */
export type StreamFormOutput = z.output<typeof streamFormSchema>;

export const STREAM_FORM_DEFAULTS: StreamFormValues = {
  sourceType: 'file',
  name: '',
  path: '',
  videoId: '',
  mode: 'copy',
  videoCodec: 'h264',
  fps: 25,
  bitrateKbps: 2500,
  width: undefined,
  height: undefined,
  gop: 50,
  preset: 'veryfast',
  audioMode: 'copy',
  loop: true,
  publishUser: '',
  publishPass: '',
};

/** Prefills the form from an existing stream for edit mode. */
export function streamToFormValues(stream: StreamDto): StreamFormValues {
  return {
    sourceType: stream.sourceType,
    name: stream.name,
    path: stream.path,
    videoId: stream.videoId ?? '',
    mode: stream.mode,
    videoCodec: stream.videoCodec ?? 'h264',
    fps: stream.fps ?? 25,
    bitrateKbps: stream.bitrateKbps ?? 2500,
    width: stream.width ?? undefined,
    height: stream.height ?? undefined,
    gop: stream.gop ?? 50,
    preset: stream.preset ?? 'veryfast',
    audioMode: stream.audioMode,
    loop: stream.loop,
    publishUser: stream.publishUser ?? '',
    publishPass: '', // never echoed by the API — blank means "keep unset / unchanged"
  };
}

/** Maps validated form values to the `POST /api/streams` payload (branch-pruned). */
export function toCreateStreamInput(values: StreamFormOutput): CreateStreamInput {
  if (values.sourceType === 'external') {
    return {
      sourceType: 'external',
      name: values.name,
      path: values.path,
      ...(values.publishUser && values.publishPass
        ? { publishUser: values.publishUser, publishPass: values.publishPass }
        : {}),
    };
  }
  return {
    sourceType: 'file',
    name: values.name,
    path: values.path,
    videoId: values.videoId,
    mode: values.mode,
    audioMode: values.audioMode,
    loop: values.loop,
    // Encoding values are sent even in copy mode (server stores them; ffmpeg
    // ignores them) so switching to transcode later keeps the user's numbers.
    videoCodec: values.videoCodec,
    fps: values.fps,
    bitrateKbps: values.bitrateKbps,
    gop: values.gop,
    preset: values.preset,
    ...(values.width !== undefined && values.height !== undefined ? { width: values.width, height: values.height } : {}),
  };
}

/** Maps form values to a `PATCH /api/streams/:id` payload — sourceType is immutable. */
export function toPatchStreamInput(values: StreamFormOutput): PatchStreamInput {
  const { sourceType, ...rest } = toCreateStreamInput(values);
  return rest;
}

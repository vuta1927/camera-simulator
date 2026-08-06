import { z } from 'zod';
import { PRESET_VALUES, type CreateStreamInput, type PatchStreamInput, type StreamDto } from '@shared/stream-types';

/** Mirrors server PATH_RE in stream-validation.ts — keep in lockstep. */
export const PATH_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const requiredNumber = (message: string) =>
  z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : Number(v)), z.number({ error: message }));

const optionalNumber = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().optional(),
);

const baseStreamFormFields = {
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
  preset: z.enum(PRESET_VALUES),
  audioMode: z.enum(['copy', 'aac', 'none']),
  loop: z.boolean(),
  // File streams only: MediaMTX spawns ffmpeg when the first viewer connects.
  runOnDemand: z.boolean(),
  // Shared by both branches — allowed for file+copy and external streams only.
  whepPreviewTranscode: z.boolean(),
  // — external publisher branch —
  publishUser: z.string().max(64, 'Max 64 characters').optional(),
  publishPass: z.string().max(200, 'Max 200 characters').optional(),
};

/**
 * Options that change auth-field validation depending on edit context —
 * see `buildStreamFormSchema`'s doc for why a single fixed refine broke
 * editing an already-auth'd external stream (review finding R3).
 */
export interface StreamFormSchemaOptions {
  /** True when editing a stream that already has publish auth set server-side. */
  hadPublishAuth?: boolean;
  /** The stream's `publishUser` at the time the form was opened (edit mode only). */
  originalPublishUser?: string | null;
}

/**
 * Client-side schema mirroring server `stream-validation.ts` — identical field
 * names so 400 responses map 1:1 onto form fields. Encoding constraints only
 * apply to file/transcode; copy mode ignores (and never blocks on) them.
 *
 * The auth-pair check is schema-*options*-driven, not a fixed rule: a plain
 * `Boolean(publishUser) !== Boolean(publishPass)` check unconditionally
 * required either retyping the password or clearing both fields to save
 * *any* edit (even an unrelated rename) to an already-auth'd external
 * stream — `streamToFormValues` prefills `publishUser` from the DTO but
 * `publishPass` always blank (the API never echoes it), so that "untouched"
 * state permanently looked like an incomplete pair. `hadPublishAuth` +
 * `originalPublishUser` let the refine recognize "still showing the
 * unchanged prefilled username, password still blank" as untouched (valid)
 * while still rejecting a genuinely incomplete pair (a *new* or *changed*
 * username with no password) or a brand-new stream missing one half.
 */
export function buildStreamFormSchema(options: StreamFormSchemaOptions = {}) {
  const { hadPublishAuth = false, originalPublishUser = null } = options;

  return z.object(baseStreamFormFields).superRefine((data, ctx) => {
    if (data.sourceType === 'file' && !data.videoId) {
      ctx.addIssue({ code: 'custom', path: ['videoId'], message: 'Select a source video' });
    }
    if (data.sourceType === 'file' && (data.width === undefined) !== (data.height === undefined)) {
      const missing = data.width === undefined ? 'width' : 'height';
      ctx.addIssue({ code: 'custom', path: [missing], message: 'Set both width and height, or neither' });
    }
    if (data.sourceType === 'external') {
      const userSet = Boolean(data.publishUser);
      const passSet = Boolean(data.publishPass);
      const isUntouchedExistingAuth = hadPublishAuth && !passSet && data.publishUser === (originalPublishUser ?? '');
      if (userSet !== passSet && !isUntouchedExistingAuth) {
        const missing = data.publishUser ? 'publishPass' : 'publishUser';
        ctx.addIssue({ code: 'custom', path: [missing], message: 'Username and password go together' });
      }
    }
  });
}

/** Default instance (create-mode rules) — used only to derive the shared value types below; runtime validation always goes through `buildStreamFormSchema`. */
const streamFormSchema = buildStreamFormSchema();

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
  runOnDemand: false,
  whepPreviewTranscode: false,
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
    // `StreamDto.preset` stays a loose `string | null` (mirrors the DB's
    // plain text column) — the server only ever writes one of
    // `PRESET_VALUES` into it (enum-validated at every write), so this cast
    // is safe without widening the whole DTO type for one field.
    preset: (stream.preset as StreamFormValues['preset'] | null) ?? 'veryfast',
    audioMode: stream.audioMode,
    loop: stream.loop,
    runOnDemand: stream.runOnDemand,
    whepPreviewTranscode: stream.whepPreviewTranscode,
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
      whepPreviewTranscode: values.whepPreviewTranscode,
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
    runOnDemand: values.runOnDemand,
    // A transcoded file stream is already WebRTC-friendly — the server rejects
    // the combination, so a stale toggle from copy mode is dropped here.
    whepPreviewTranscode: values.mode === 'transcode' ? false : values.whepPreviewTranscode,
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

/**
 * Maps form values to a `PATCH /api/streams/:id` payload — sourceType is
 * immutable. `allowClear` must only be `true` when the stream already had
 * publish auth *and* the user actually edited one of the two auth fields
 * (react-hook-form's `dirtyFields`) — otherwise leaving them at their
 * always-blank default (`streamToFormValues` never echoes the real
 * password) would silently wipe auth on every unrelated edit (e.g. renaming
 * the stream). Only when both conditions hold does "left blank" mean
 * "intentionally cleared" rather than "untouched"; the server-side clear
 * itself is the H2 fix (explicit `null` on both fields).
 */
export function toPatchStreamInput(values: StreamFormOutput, allowClear = false): PatchStreamInput {
  const { sourceType, ...rest } = toCreateStreamInput(values);
  if (values.sourceType === 'external' && allowClear && !values.publishUser && !values.publishPass) {
    return { ...rest, publishUser: null, publishPass: null };
  }
  return rest;
}

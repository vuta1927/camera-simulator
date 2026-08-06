import { useEffect, useMemo, useRef } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { StreamDto } from '@shared/stream-types';
import { ApiError } from '@/lib/api-client';
import { slugifyPath } from '@/lib/slugify-path';
import {
  STREAM_FORM_DEFAULTS,
  buildStreamFormSchema,
  streamToFormValues,
  type StreamFormOutput,
  type StreamFormValues,
} from '@/features/streams/stream-form-schema';

export type StreamForm = UseFormReturn<StreamFormValues, unknown, StreamFormOutput>;

/**
 * react-hook-form wiring for the create/edit stream dialog: zod resolver
 * (validate on blur, revalidate on change per §5.4), edit prefill, and
 * name→path slug sync that stops as soon as the user edits path directly.
 *
 * The schema is built per-`editStream` (not the shared default instance) so
 * the auth-pair refine knows whether this edit's blank password field means
 * "untouched" vs. "incomplete" — see `buildStreamFormSchema`'s doc (R3).
 */
export function useStreamForm(editStream: StreamDto | null): StreamForm & { markPathTouched: () => void } {
  const schema = useMemo(
    () => buildStreamFormSchema({ hadPublishAuth: editStream?.hasPublishAuth ?? false, originalPublishUser: editStream?.publishUser ?? null }),
    [editStream],
  );

  const form = useForm<StreamFormValues, unknown, StreamFormOutput>({
    resolver: zodResolver(schema),
    defaultValues: editStream ? streamToFormValues(editStream) : STREAM_FORM_DEFAULTS,
    mode: 'onBlur',
    reValidateMode: 'onChange',
  });

  // Path follows the slugified name until the user touches path (or we edit an existing stream).
  const pathTouchedRef = useRef(editStream !== null);
  const name = form.watch('name');
  useEffect(() => {
    if (pathTouchedRef.current) return;
    form.setValue('path', slugifyPath(name), { shouldValidate: form.formState.errors.path !== undefined });
  }, [name, form]);

  return Object.assign(form, {
    markPathTouched: () => {
      pathTouchedRef.current = true;
    },
  });
}

/** Server field names our form shares — anything else falls back to a toast. */
const FORM_FIELDS = new Set<keyof StreamFormValues>([
  'name', 'path', 'videoId', 'mode', 'videoCodec', 'fps', 'bitrateKbps',
  'width', 'height', 'gop', 'preset', 'audioMode', 'loop', 'runOnDemand', 'whepPreviewTranscode', 'publishUser', 'publishPass',
]);

/**
 * Maps a server 400 onto the offending form field (§5.4 "server 400s mapped
 * to the offending field"). Returns true when handled inline; false when the
 * caller should surface a toast instead.
 */
export function applyServerErrorToForm(form: StreamForm, error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;

  if (error.code === 'PATH_TAKEN') {
    form.setError('path', { type: 'server', message: 'This path is already used by another stream' });
    return true;
  }
  if (error.code === 'COPY_INCOMPATIBLE') {
    form.setError('mode', { type: 'server', message: error.message });
    return true;
  }
  if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details)) {
    let mapped = false;
    for (const issue of error.details as Array<{ path?: unknown[]; message?: string }>) {
      const field = issue.path?.[0];
      if (typeof field === 'string' && FORM_FIELDS.has(field as keyof StreamFormValues)) {
        form.setError(field as keyof StreamFormValues, { type: 'server', message: issue.message ?? 'Invalid value' });
        mapped = true;
      }
    }
    return mapped;
  }
  return false;
}

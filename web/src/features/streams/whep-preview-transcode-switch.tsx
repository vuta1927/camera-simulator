import type { ReactElement } from 'react';
import { FormField } from '@/features/streams/stream-form-field';
import type { StreamForm } from '@/features/streams/use-stream-form';
import { cn } from '@/lib/utils';

/**
 * Opt-in toggle for the per-stream WHEP preview transcode (§roadmap #1).
 * Rendered only where the combination is allowed: file+copy streams and
 * external-publisher streams — a transcoded file stream is already
 * WebRTC-friendly (server rejects the combination). Same switch styling as
 * `LoopSwitch` in video-source-fields.tsx.
 */
export function WhepPreviewTranscodeSwitch({ form }: { form: StreamForm }): ReactElement {
  const enabled = form.watch('whepPreviewTranscode');
  const error = form.formState.errors.whepPreviewTranscode?.message;

  return (
    <FormField
      label="Browser preview transcode"
      error={error}
      help="Re-encodes a browser-friendly copy for the WHEP preview only (H.264 baseline, no B-frames). RTSP output is unchanged. Uses CPU; preview is video-only."
    >
      <label className="flex cursor-pointer items-center gap-3 text-[13px] text-muted-foreground">
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          onChange={(e) => form.setValue('whepPreviewTranscode', e.target.checked, { shouldDirty: true })}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cn(
            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-[120ms] peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-popover',
            enabled ? 'bg-primary' : 'bg-secondary',
          )}
        >
          <span
            className={cn(
              'absolute h-4 w-4 rounded-full transition-[left] duration-[120ms]',
              enabled ? 'left-[18px] bg-primary-foreground' : 'left-0.5 bg-muted-foreground',
            )}
          />
        </span>
        Publish a separate WebRTC-friendly preview path
      </label>
    </FormField>
  );
}

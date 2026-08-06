import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import type { VideoDto } from '@shared/video-types';
import { Select } from '@/components/ui/select';
import { useVideos } from '@/hooks/use-videos';
import { formatBytes, formatCodec, formatDuration } from '@/lib/format';
import { AudioModeRadio } from '@/features/streams/audio-mode-radio';
import { EncodingFieldset } from '@/features/streams/encoding-fieldset';
import { ModeToggle } from '@/features/streams/mode-toggle';
import { FormField } from '@/features/streams/stream-form-field';
import type { StreamForm } from '@/features/streams/use-stream-form';
import { WhepPreviewTranscodeSwitch } from '@/features/streams/whep-preview-transcode-switch';
import { cn } from '@/lib/utils';

function videoOptionLabel(video: VideoDto): string {
  return `${video.originalName} · ${formatCodec(video.videoCodec) ?? video.videoCodec} · ${formatDuration(video.durationSec)} · ${formatBytes(video.sizeBytes)}`;
}

/** On-demand switch — MediaMTX spawns ffmpeg only while a viewer is connected. */
function RunOnDemandSwitch({ form }: { form: StreamForm }): ReactElement {
  const enabled = form.watch('runOnDemand');
  return (
    <FormField
      label="Start on demand"
      help='ffmpeg starts only while a viewer is connected — saves CPU for mostly-idle streams. While armed with no viewer, the stream shows WAITING.'
    >
      <label className="flex cursor-pointer items-center gap-3 text-[13px] text-muted-foreground">
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          onChange={(e) => form.setValue('runOnDemand', e.target.checked, { shouldDirty: true })}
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
        Spawn ffmpeg only when the first viewer connects
      </label>
    </FormField>
  );
}

/** Loop switch with copy-mode boundary-glitch help text. */
function LoopSwitch({ form }: { form: StreamForm }): ReactElement {
  const loop = form.watch('loop');
  const mode = form.watch('mode');
  return (
    <FormField
      label="Loop playback"
      help={
        mode === 'copy'
          ? 'In copy mode readers may see a brief timestamp glitch at each loop boundary — transcode mode loops seamlessly.'
          : undefined
      }
    >
      <label className="flex cursor-pointer items-center gap-3 text-[13px] text-muted-foreground">
        <input
          type="checkbox"
          role="switch"
          checked={loop}
          onChange={(e) => form.setValue('loop', e.target.checked, { shouldDirty: true })}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cn(
            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-[120ms] peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-popover',
            loop ? 'bg-primary' : 'bg-secondary',
          )}
        >
          <span
            className={cn(
              'absolute h-4 w-4 rounded-full transition-[left] duration-[120ms]',
              loop ? 'left-[18px] bg-primary-foreground' : 'left-0.5 bg-muted-foreground',
            )}
          />
        </span>
        Restart the video from the beginning when it ends
      </label>
    </FormField>
  );
}

/** VIDEO FILE branch of the stream form: source select, mode, encoding, audio, loop. */
export function VideoSourceFields({ form }: { form: StreamForm }): ReactElement {
  const videos = useVideos();
  const mode = form.watch('mode');
  const errors = form.formState.errors;

  return (
    <>
      <FormField
        label="Source video"
        htmlFor="f-video"
        error={errors.videoId?.message}
        help={
          <>
            Need another file?{' '}
            <Link to="/library" className="font-medium text-primary hover:underline">
              Upload video
            </Link>{' '}
            in the library first.
          </>
        }
      >
        <Select id="f-video" className="font-mono text-[13px]" invalid={!!errors.videoId} {...form.register('videoId')}>
          <option value="">
            {videos.isLoading ? 'Loading videos…' : (videos.data?.length ?? 0) === 0 ? 'No videos uploaded yet' : 'Select a video…'}
          </option>
          {(videos.data ?? []).map((video) => (
            <option key={video.id} value={video.id}>
              {videoOptionLabel(video)}
            </option>
          ))}
        </Select>
      </FormField>

      <ModeToggle
        value={mode}
        onChange={(v) => {
          form.setValue('mode', v, { shouldDirty: true });
          form.clearErrors('mode');
        }}
        error={errors.mode?.message}
      />

      <EncodingFieldset form={form} disabled={mode === 'copy'} />

      <AudioModeRadio value={form.watch('audioMode')} onChange={(v) => form.setValue('audioMode', v, { shouldDirty: true })} />

      <LoopSwitch form={form} />

      <RunOnDemandSwitch form={form} />

      {mode === 'copy' ? <WhepPreviewTranscodeSwitch form={form} /> : null}
    </>
  );
}

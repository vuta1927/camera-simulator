import type { ReactElement } from 'react';
import { Info } from 'lucide-react';
import { Input, InputWithSuffix } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormField } from '@/features/streams/stream-form-field';
import type { StreamForm } from '@/features/streams/use-stream-form';

const PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow'] as const;

/**
 * Encoding fieldset (§5.4). In copy mode the whole fieldset is DIMMED — never
 * hidden: opacity .45 + pointer-events none + native disabled + aria-disabled,
 * with the ignored-settings note kept outside the dimmed region so it stays
 * readable.
 */
export function EncodingFieldset({ form, disabled }: { form: StreamForm; disabled: boolean }): ReactElement {
  const { register, formState } = form;
  const errors = formState.errors;

  return (
    <div>
      <fieldset
        disabled={disabled}
        aria-disabled={disabled || undefined}
        className={
          disabled
            ? 'pointer-events-none space-y-5 rounded-lg border border-border bg-card/40 p-4 opacity-45'
            : 'space-y-5 rounded-lg border border-border bg-card/40 p-4'
        }
      >
        <legend className="px-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Encoding</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Video codec" htmlFor="f-codec">
            <Select id="f-codec" className="font-mono text-[13px]" {...register('videoCodec')}>
              <option value="h264">H.264 (libx264)</option>
              <option value="h265">H.265 (libx265)</option>
            </Select>
          </FormField>
          <FormField label="Preset" htmlFor="f-preset">
            <Select id="f-preset" className="font-mono text-[13px]" {...register('preset')}>
              {PRESETS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </Select>
          </FormField>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <FormField label="Frame rate" htmlFor="f-fps" error={errors.fps?.message}>
            <InputWithSuffix suffix="fps">
              <Input id="f-fps" inputMode="numeric" className="pr-11 font-mono text-[13px]" invalid={!!errors.fps} {...register('fps')} />
            </InputWithSuffix>
          </FormField>
          <FormField label="Bitrate" htmlFor="f-bitrate" error={errors.bitrateKbps?.message}>
            <InputWithSuffix suffix="kbps">
              <Input id="f-bitrate" inputMode="numeric" className="pr-[52px] font-mono text-[13px]" invalid={!!errors.bitrateKbps} {...register('bitrateKbps')} />
            </InputWithSuffix>
          </FormField>
          <FormField label="GOP size" htmlFor="f-gop" error={errors.gop?.message}>
            <InputWithSuffix suffix="frames">
              <Input id="f-gop" inputMode="numeric" className="pr-[60px] font-mono text-[13px]" invalid={!!errors.gop} {...register('gop')} />
            </InputWithSuffix>
          </FormField>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Width" labelSuffix="— blank keeps source" htmlFor="f-width" error={errors.width?.message}>
            <InputWithSuffix suffix="px">
              <Input id="f-width" inputMode="numeric" placeholder="source" className="pr-9 font-mono text-[13px]" invalid={!!errors.width} {...register('width')} />
            </InputWithSuffix>
          </FormField>
          <FormField label="Height" labelSuffix="— blank keeps source" htmlFor="f-height" error={errors.height?.message}>
            <InputWithSuffix suffix="px">
              <Input id="f-height" inputMode="numeric" placeholder="source" className="pr-9 font-mono text-[13px]" invalid={!!errors.height} {...register('height')} />
            </InputWithSuffix>
          </FormField>
        </div>
      </fieldset>
      {disabled ? (
        <p className="mt-2 flex items-start gap-2 text-[13px] text-muted-foreground">
          <Info className="mt-[3px] h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            Encoding settings are ignored in copy mode — switch to{' '}
            <span className="font-medium text-foreground">Transcode</span> to re-encode the source.
          </span>
        </p>
      ) : null}
    </div>
  );
}

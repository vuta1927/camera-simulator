import type { ReactElement } from 'react';
import type { AudioMode } from '@shared/stream-types';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

const OPTIONS: { value: AudioMode; label: string }[] = [
  { value: 'copy', label: 'Copy' },
  { value: 'aac', label: 'AAC' },
  { value: 'none', label: 'None' },
];

/** 3-option audio radio row (§5.4): Copy / AAC transcode / None. */
export function AudioModeRadio({ value, onChange }: { value: AudioMode; onChange: (v: AudioMode) => void }): ReactElement {
  return (
    <div>
      <Label>Audio</Label>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Audio handling">
        {OPTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                'flex cursor-pointer items-center justify-center gap-2 rounded-md border py-2 text-[13px] transition-colors duration-[120ms] focus-within:ring-2 focus-within:ring-ring',
                selected
                  ? 'border-primary bg-primary/10 font-medium text-primary'
                  : 'border-input text-muted-foreground hover:border-muted-foreground/50 hover:text-foreground',
              )}
            >
              <input
                type="radio"
                name="audio-mode"
                value={option.value}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              <span
                className={cn(
                  'flex h-4 w-4 items-center justify-center rounded-full border-2',
                  selected ? 'border-primary' : 'border-input',
                )}
                aria-hidden
              >
                {selected ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
              </span>
              {option.label}
            </label>
          );
        })}
      </div>
    </div>
  );
}

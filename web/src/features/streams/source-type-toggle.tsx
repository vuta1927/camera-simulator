import type { ReactElement } from 'react';
import type { SourceType } from '@shared/stream-types';
import { Label } from '@/components/ui/label';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import { ToggleExplainer } from '@/features/streams/stream-form-field';

const EXPLAINERS: Record<SourceType, string> = {
  file: 'Loop an uploaded video file as the camera signal.',
  external: 'A third party pushes video to this server — nothing is uploaded or encoded here.',
};

interface SourceTypeToggleProps {
  value: SourceType;
  onChange: (value: SourceType) => void;
  /** sourceType is immutable after create — toggle locks in edit mode. */
  disabled?: boolean;
}

/**
 * First field of the create/edit form (§5.4/§5.11). Switching SWAPS the lower
 * sections (mutually exclusive concepts) — unlike copy/transcode which dims.
 */
export function SourceTypeToggle({ value, onChange, disabled }: SourceTypeToggleProps): ReactElement {
  return (
    <div>
      <Label>Source type</Label>
      <div className={disabled ? 'pointer-events-none opacity-45' : undefined} aria-disabled={disabled || undefined}>
        <SegmentedToggle
          aria-label="Source type"
          value={value}
          onChange={onChange}
          options={[
            { value: 'file', label: 'Video file' },
            { value: 'external', label: 'External publisher' },
          ]}
        />
      </div>
      <ToggleExplainer>
        {disabled ? 'Source type cannot be changed after a stream is created.' : EXPLAINERS[value]}
      </ToggleExplainer>
    </div>
  );
}

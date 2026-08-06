import type { ReactElement } from 'react';
import type { StreamMode } from '@shared/stream-types';
import { Label } from '@/components/ui/label';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import { ToggleExplainer } from '@/features/streams/stream-form-field';

const EXPLAINERS: Record<StreamMode, string> = {
  copy: 'Repackage the source stream as-is — no re-encoding, near-zero CPU.',
  transcode: 'Re-encode the source with the settings below — one ffmpeg transcode per stream.',
};

interface ModeToggleProps {
  value: StreamMode;
  onChange: (value: StreamMode) => void;
  error?: string;
}

/** COPY | TRANSCODE segmented toggle with one-line explainer (§5.4). */
export function ModeToggle({ value, onChange, error }: ModeToggleProps): ReactElement {
  return (
    <div>
      <Label>Mode</Label>
      <SegmentedToggle
        aria-label="Stream mode"
        value={value}
        onChange={onChange}
        options={[
          { value: 'copy', label: 'Copy' },
          { value: 'transcode', label: 'Transcode' },
        ]}
      />
      {error ? (
        <p className="mt-1.5 text-[13px] text-destructive" role="alert">{error}</p>
      ) : (
        <ToggleExplainer>{EXPLAINERS[value]}</ToggleExplainer>
      )}
    </div>
  );
}

import { useEffect, useRef, type ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import type { StreamStatus } from '@shared/stream-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ExternalPublisherFields } from '@/features/streams/external-publisher-fields';
import { usePublishUrl } from '@/features/streams/publish-url-panel';
import { SourceTypeToggle } from '@/features/streams/source-type-toggle';
import { FormField } from '@/features/streams/stream-form-field';
import { toCreateStreamInput, toPatchStreamInput } from '@/features/streams/stream-form-schema';
import { applyServerErrorToForm, useStreamForm } from '@/features/streams/use-stream-form';
import { VideoSourceFields } from '@/features/streams/video-source-fields';
import { useCreateStream, useRestartStream, useUpdateStream, type StreamView } from '@/hooks/use-streams';

const DESCRIPTIONS = {
  file: 'Serve a video file as a simulated RTSP camera.',
  external: 'Open an RTSP path and let an external encoder publish into it.',
} as const;

const ACTIVE_STATUSES: StreamStatus[] = ['RUNNING', 'STARTING', 'WAITING'];

interface StreamFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present → edit mode (prefilled, sourceType locked); absent → create. */
  stream?: StreamView;
}

interface StreamFormContentProps {
  stream: StreamView | null;
  /** Dirty-guarded close — Cancel button. */
  requestClose: () => void;
  /** Unguarded close — after a successful save. */
  forceClose: () => void;
  /** Reports RHF dirtiness up so Esc/backdrop close can confirm-guard. */
  onDirtyChange: (dirty: boolean) => void;
}

function StreamFormContent({ stream, requestClose, forceClose, onDirtyChange }: StreamFormContentProps): ReactElement {
  const form = useStreamForm(stream);
  const create = useCreateStream();
  const update = useUpdateStream();
  const restart = useRestartStream();
  const restartAfterSaveRef = useRef(false);

  const isDirty = form.formState.isDirty;
  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const sourceType = form.watch('sourceType');
  const path = form.watch('path');
  const rtspPreview = usePublishUrl(path);
  const isActive = stream !== null && ACTIVE_STATUSES.includes(stream.status);
  const saving = create.isPending || update.isPending;

  const submit = form.handleSubmit(async (values) => {
    try {
      if (stream) {
        await update.mutateAsync({ id: stream.id, input: toPatchStreamInput(values) });
        if (restartAfterSaveRef.current) restart.mutate(stream);
      } else {
        await create.mutateAsync(toCreateStreamInput(values));
      }
      forceClose();
    } catch (error) {
      if (!applyServerErrorToForm(form, error)) {
        toast.error(stream ? 'Failed to save stream' : 'Failed to create stream', {
          description: error instanceof Error ? error.message : undefined,
        });
      }
    }
  });

  return (
    <form
      onSubmit={(e) => {
        restartAfterSaveRef.current = false;
        void submit(e);
      }}
      noValidate
    >
      <DialogHeader>
        <DialogTitle>{stream ? `Edit ${stream.name}` : 'New stream'}</DialogTitle>
        <DialogDescription>{DESCRIPTIONS[sourceType]}</DialogDescription>
      </DialogHeader>

      <div className="space-y-5 p-6">
        <SourceTypeToggle
          value={sourceType}
          onChange={(v) => form.setValue('sourceType', v, { shouldDirty: true })}
          disabled={stream !== null}
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Stream name" htmlFor="f-name" error={form.formState.errors.name?.message}>
            <Input id="f-name" placeholder="e.g. cam-lobby-01" invalid={!!form.formState.errors.name} {...form.register('name')} />
          </FormField>
          <FormField
            label="Path"
            htmlFor="f-path"
            error={form.formState.errors.path?.message}
            help={
              <span className="block truncate font-mono text-[11px] text-muted-foreground/60">
                → {rtspPreview.replace(new RegExp(`/${path || '…'}$`), '/')}
                <span className="text-primary">{path || '…'}</span>
              </span>
            }
          >
            <Input
              id="f-path"
              placeholder="auto from name"
              className="font-mono text-[13px]"
              invalid={!!form.formState.errors.path}
              {...form.register('path', { onChange: form.markPathTouched })}
            />
          </FormField>
        </div>

        {sourceType === 'file' ? (
          <VideoSourceFields form={form} />
        ) : (
          <ExternalPublisherFields form={form} editingWithAuth={stream?.hasPublishAuth} />
        )}

        {isActive ? (
          <p className="flex items-start gap-2 rounded-md border border-status-starting/30 bg-status-starting/10 p-3 text-[13px] text-status-starting" role="status">
            <TriangleAlert className="mt-[3px] h-3.5 w-3.5 shrink-0" aria-hidden />
            This stream is currently active — changes only apply after a restart.
          </p>
        ) : null}
      </div>

      <DialogFooter>
        <Button variant="secondary" onClick={requestClose} disabled={saving}>
          Cancel
        </Button>
        {isActive ? (
          <Button
            variant="secondary"
            disabled={saving}
            onClick={(e) => {
              restartAfterSaveRef.current = true;
              void submit(e);
            }}
          >
            Save &amp; Restart
          </Button>
        ) : null}
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : stream ? 'Save' : 'Create stream'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Create/edit stream dialog (§5.5, 640px). Source-type toggle swaps sections;
 * dirty-form confirm guards Esc/backdrop/Cancel close; server 400s land on
 * the offending field.
 */
export function StreamFormDialog({ open, onOpenChange, stream }: StreamFormDialogProps): ReactElement {
  const dirtyRef = useRef(false);

  const handleOpenChange = (next: boolean): void => {
    if (!next && dirtyRef.current && !window.confirm('Discard unsaved changes?')) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-[640px] p-0">
        {open ? (
          <StreamFormContent
            key={stream?.id ?? 'create'}
            stream={stream ?? null}
            requestClose={() => handleOpenChange(false)}
            forceClose={() => {
              dirtyRef.current = false;
              onOpenChange(false);
            }}
            onDirtyChange={(d) => {
              dirtyRef.current = d;
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

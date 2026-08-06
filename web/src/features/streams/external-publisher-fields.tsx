import type { ReactElement } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PublishUrlPanel } from '@/features/streams/publish-url-panel';
import type { StreamForm } from '@/features/streams/use-stream-form';
import { WhepPreviewTranscodeSwitch } from '@/features/streams/whep-preview-transcode-switch';

/**
 * EXTERNAL PUBLISHER branch (§5.11): publish-URL panel + optional publish
 * auth. Replaces (never stacks with) the video-file sections.
 */
export function ExternalPublisherFields({ form, editingWithAuth }: { form: StreamForm; editingWithAuth?: boolean }): ReactElement {
  const errors = form.formState.errors;
  const userError = errors.publishUser?.message;
  const passError = errors.publishPass?.message;

  return (
    <>
      <PublishUrlPanel path={form.watch('path')} />

      <div>
        <Label>
          Publish authentication <span className="normal-case tracking-normal text-muted-foreground/60">— optional</span>
        </Label>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="sr-only" htmlFor="f-publish-user">Publish username</label>
            <Input
              id="f-publish-user"
              className="font-mono text-[13px]"
              placeholder="username"
              autoComplete="off"
              invalid={!!userError}
              {...form.register('publishUser')}
            />
            {userError ? <p className="mt-1.5 text-[13px] text-destructive" role="alert">{userError}</p> : null}
          </div>
          <div>
            <label className="sr-only" htmlFor="f-publish-pass">Publish password</label>
            <Input
              id="f-publish-pass"
              type="password"
              className="font-mono text-[13px]"
              placeholder={editingWithAuth ? '••••••• (unchanged)' : 'password'}
              autoComplete="new-password"
              invalid={!!passError}
              {...form.register('publishPass')}
            />
            {passError ? <p className="mt-1.5 text-[13px] text-destructive" role="alert">{passError}</p> : null}
          </div>
        </div>
        <p className="mt-1.5 text-[13px] text-muted-foreground">Leave empty to allow any publisher on this path.</p>
      </div>

      <WhepPreviewTranscodeSwitch form={form} />
    </>
  );
}

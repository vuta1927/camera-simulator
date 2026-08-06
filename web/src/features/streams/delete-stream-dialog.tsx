import type { ReactElement } from 'react';
import type { StreamView } from '@/hooks/use-streams';
import { useDeleteStream } from '@/hooks/use-streams';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface DeleteStreamDialogProps {
  stream: StreamView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Destructive confirm naming the stream (§5.5): "Delete stream cam-lobby-01?". */
export function DeleteStreamDialog({ stream, open, onOpenChange }: DeleteStreamDialogProps): ReactElement {
  const deleteStream = useDeleteStream();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete stream {stream.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            The stream will be stopped and removed. Its RTSP path{' '}
            <code className="font-mono text-xs text-foreground">/{stream.path}</code> stops serving immediately. This
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => deleteStream.mutate(stream)}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

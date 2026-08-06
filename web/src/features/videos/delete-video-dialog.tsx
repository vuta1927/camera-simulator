import type { ReactElement } from 'react';
import type { VideoDto } from '@shared/video-types';
import { useDeleteVideo } from '@/hooks/use-videos';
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

interface DeleteVideoDialogProps {
  video: VideoDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Destructive confirm naming the file (§5.5). Only reachable when the video is unused. */
export function DeleteVideoDialog({ video, open, onOpenChange }: DeleteVideoDialogProps): ReactElement {
  const deleteVideo = useDeleteVideo();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {video.originalName}?</AlertDialogTitle>
          <AlertDialogDescription>
            The file is removed from the library and from disk. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => deleteVideo.mutate(video)}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

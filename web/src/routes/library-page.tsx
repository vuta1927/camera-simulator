import type { ReactElement } from 'react';
import { Info, Upload } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/common/empty-state';
import { UploadDropzone } from '@/features/videos/upload-dropzone';
import { VideoTable } from '@/features/videos/video-table';
import { useSystemInfo } from '@/hooks/use-system-info';
import { useVideos } from '@/hooks/use-videos';
import { formatBytes } from '@/lib/format';

/** `/library` — dropzone with XHR progress + §5.7 files table with delete protection. */
export function LibraryPage(): ReactElement {
  const { data: videos, isLoading, isError, error } = useVideos();
  const system = useSystemInfo();
  const totalBytes = (videos ?? []).reduce((sum, v) => sum + v.sizeBytes, 0);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-bold leading-[34px] tracking-tight">Video Library</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {videos ? (
              <>
                {videos.length} {videos.length === 1 ? 'file' : 'files'} ·{' '}
                <span className="font-mono text-xs">{formatBytes(totalBytes)}</span> stored
              </>
            ) : (
              'Loading…'
            )}
          </p>
        </div>
      </div>

      <UploadDropzone maxUploadBytes={system.data?.limits.maxUploadBytes} className="mb-6" />

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : isError ? (
        <EmptyState
          icon={<Upload size={48} strokeWidth={1.5} />}
          title="Could not load library"
          description={error instanceof Error ? error.message : 'The API is unreachable.'}
        />
      ) : videos && videos.length > 0 ? (
        <>
          <VideoTable videos={videos} />
          <p className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground">
            <Info className="h-3.5 w-3.5" aria-hidden />
            Files in use by a stream cannot be deleted. Stop and delete the streams first.
          </p>
        </>
      ) : (
        <EmptyState
          icon={<Upload size={48} strokeWidth={1.5} />}
          title="Library is empty"
          description="Upload a video file to use as a stream source."
        />
      )}
    </>
  );
}

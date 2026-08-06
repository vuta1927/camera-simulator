import { useCallback, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { ApiErrorResponse } from '@shared/api-types';
import type { VideoDto } from '@shared/video-types';
import { apiDelete, apiGet } from '@/lib/api-client';

export function useVideos(): UseQueryResult<VideoDto[]> {
  return useQuery<VideoDto[]>({ queryKey: ['videos'], queryFn: () => apiGet('/videos') });
}

export function useDeleteVideo(): UseMutationResult<void, Error, VideoDto> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (video: VideoDto) => apiDelete(`/videos/${video.id}`),
    onSuccess: (_data, video) => {
      void queryClient.invalidateQueries({ queryKey: ['videos'] });
      toast.success(`Deleted ${video.originalName}`);
    },
    onError: (error, video) => {
      // 409 VIDEO_IN_USE (and anything else) surfaces as an error toast.
      toast.error(`Cannot delete ${video.originalName}`, { description: error.message });
    },
  });
}

export interface UploadState {
  file: File | null;
  /** 0–100 while uploading. */
  percent: number;
  uploading: boolean;
  error: string | null;
}

const UPLOAD_ERROR_MESSAGES: Record<string, string> = {
  UNSUPPORTED_EXTENSION: 'Unsupported file type — use mp4, mkv, mov or avi.',
  FILE_TOO_LARGE: 'File exceeds the maximum upload size.',
  DISK_FULL: 'Server disk is full — upload aborted.',
  PROBE_FAILED: 'File could not be read as a video.',
  NO_FILE: 'No file was received by the server.',
};

/**
 * XHR-based upload for `POST /api/videos` — `fetch` has no upload progress.
 * Exposes monotonic percent, a cancel that aborts the request, and maps
 * server error codes to human messages.
 */
export function useUploadVideo(): UploadState & { upload: (file: File) => void; cancel: () => void } {
  const queryClient = useQueryClient();
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const [state, setState] = useState<UploadState>({ file: null, percent: 0, uploading: false, error: null });

  const upload = useCallback(
    (file: File) => {
      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;
      setState({ file, percent: 0, uploading: true, error: null });

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percent = Math.round((event.loaded / event.total) * 100);
          setState((prev) => ({ ...prev, percent: Math.max(prev.percent, percent) }));
        }
      };

      xhr.onload = () => {
        xhrRef.current = null;
        if (xhr.status >= 200 && xhr.status < 300) {
          setState({ file: null, percent: 0, uploading: false, error: null });
          void queryClient.invalidateQueries({ queryKey: ['videos'] });
          toast.success('Upload complete', { description: file.name });
          return;
        }
        let message = `Upload failed (HTTP ${xhr.status})`;
        try {
          const body = JSON.parse(xhr.responseText) as ApiErrorResponse;
          message = UPLOAD_ERROR_MESSAGES[body.error.code] ?? body.error.message;
        } catch {
          // keep generic message
        }
        setState({ file, percent: 0, uploading: false, error: message });
        toast.error('Upload failed', { description: message });
      };

      xhr.onerror = () => {
        xhrRef.current = null;
        setState({ file, percent: 0, uploading: false, error: 'Network error during upload.' });
        toast.error('Upload failed', { description: 'Network error during upload.' });
      };

      xhr.onabort = () => {
        xhrRef.current = null;
        setState({ file: null, percent: 0, uploading: false, error: null });
      };

      const form = new FormData();
      form.append('file', file);
      xhr.open('POST', '/api/videos');
      xhr.send(form);
    },
    [queryClient],
  );

  const cancel = useCallback(() => {
    xhrRef.current?.abort();
  }, []);

  return { ...state, upload, cancel };
}

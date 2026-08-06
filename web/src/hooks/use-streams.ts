import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { CreateStreamInput, PatchStreamInput, PatchStreamResult, StreamActionResult, StreamDto, StreamStatus } from '@shared/stream-types';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api-client';
import type { RuntimeMap } from '@/hooks/use-sse-stream-state';

/** StreamDto merged with live runtime — status/readers come from SSE once connected. */
export interface StreamView extends StreamDto {
  readers: number;
  lastError: string | null;
}

export function useStreams(): UseQueryResult<StreamDto[]> & { streams: StreamView[] } {
  const query = useQuery<StreamDto[]>({ queryKey: ['streams'], queryFn: () => apiGet('/streams') });
  const runtimeQuery = useQuery<RuntimeMap>({
    queryKey: ['runtime'],
    queryFn: () => ({}), // Populated exclusively by the SSE cache patcher.
    initialData: {},
    staleTime: Infinity,
  });

  const streams = useMemo<StreamView[]>(() => {
    const runtime = runtimeQuery.data ?? {};
    return (query.data ?? []).map((stream) => {
      const rt = runtime[stream.id];
      return {
        ...stream,
        status: rt?.status ?? stream.status, // SSE always wins over the REST seed.
        readers: rt?.readers ?? 0,
        lastError: rt?.lastError ?? null,
      };
    });
  }, [query.data, runtimeQuery.data]);

  return Object.assign(query, { streams });
}

/** Optimistically patch the runtime cache; the next SSE `stream-state` reconciles it. */
function patchRuntimeStatus(runtime: RuntimeMap | undefined, id: string, status: StreamStatus): RuntimeMap {
  const prev = runtime?.[id];
  return {
    ...runtime,
    [id]: { id, readers: 0, pid: null, retries: 0, startedAt: null, lastExitCode: null, ...prev, status, lastError: null },
  };
}

type ActionMutation = UseMutationResult<StreamActionResult, Error, StreamView>;

function useStreamAction(action: 'start' | 'stop' | 'restart', optimisticStatus: StreamStatus): ActionMutation {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (stream: StreamView) => apiPost<StreamActionResult>(`/streams/${stream.id}/${action}`),
    onMutate: async (stream) => {
      const previous = queryClient.getQueryData<RuntimeMap>(['runtime']);
      queryClient.setQueryData<RuntimeMap>(['runtime'], (old) => patchRuntimeStatus(old, stream.id, optimisticStatus));
      return { previous };
    },
    onError: (error, stream, context) => {
      const ctx = context as { previous?: RuntimeMap } | undefined;
      if (ctx?.previous) queryClient.setQueryData(['runtime'], ctx.previous);
      toast.error(`Failed to ${action} ${stream.name}`, { description: error.message });
    },
    onSuccess: (result) => {
      queryClient.setQueryData<RuntimeMap>(['runtime'], (old) => ({ ...old, [result.runtime.id]: result.runtime }));
    },
  });
}

export function useStartStream(): ActionMutation {
  return useStreamAction('start', 'STARTING');
}

export function useStopStream(): ActionMutation {
  return useStreamAction('stop', 'STOPPED');
}

export function useRestartStream(): ActionMutation {
  return useStreamAction('restart', 'STARTING');
}

/**
 * Create/update mutations deliberately have no onError toast: the form dialog
 * maps server 400s onto fields (via `applyServerErrorToForm`) and only falls
 * back to a toast for unmapped errors.
 */
export function useCreateStream(): UseMutationResult<StreamDto, Error, CreateStreamInput> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateStreamInput) => apiPost<StreamDto>('/streams', input),
    onSuccess: (dto) => {
      void queryClient.invalidateQueries({ queryKey: ['streams'] });
      void queryClient.invalidateQueries({ queryKey: ['videos'] }); // usedByStreamCount changes
      toast.success(`Created stream ${dto.name}`, { description: dto.rtspUrl });
    },
  });
}

/**
 * `PATCH /api/streams/:id` always resolves (never rejects) once the config
 * itself was saved — a failed post-patch auto-restart (see H1) surfaces as
 * `restartWarning` on the 200 response, not as a request error (R2). Shown
 * here as a warning toast instead of the usual success toast; the dialog
 * still closes normally either way since the save did succeed.
 */
export function useUpdateStream(): UseMutationResult<PatchStreamResult, Error, { id: string; input: PatchStreamInput }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }) => apiPatch<PatchStreamResult>(`/streams/${id}`, input),
    onSuccess: ({ stream, restartWarning }) => {
      void queryClient.invalidateQueries({ queryKey: ['streams'] });
      void queryClient.invalidateQueries({ queryKey: ['videos'] });
      if (restartWarning) {
        toast.warning(`Saved ${stream.name}, but the automatic restart failed`, { description: restartWarning });
      } else {
        toast.success(`Saved ${stream.name}`);
      }
    },
  });
}

export function useDeleteStream(): UseMutationResult<void, Error, StreamView> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (stream: StreamView) => apiDelete(`/streams/${stream.id}`),
    onSuccess: (_data, stream) => {
      void queryClient.invalidateQueries({ queryKey: ['streams'] });
      void queryClient.invalidateQueries({ queryKey: ['videos'] }); // usedByStreamCount may change
      toast.success(`Deleted stream ${stream.name}`);
    },
    onError: (error, stream) => {
      toast.error(`Failed to delete ${stream.name}`, { description: error.message });
    },
  });
}

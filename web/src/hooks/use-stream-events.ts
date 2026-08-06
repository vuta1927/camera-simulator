import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { StreamEventPayload } from '@shared/sse-types';
import { apiGet } from '@/lib/api-client';

const MAX_EVENTS = 500;

function eventKey(e: StreamEventPayload): string {
  return `${e.ts}|${e.level}|${e.message}`;
}

/**
 * Per-stream event log: REST backfill merged with whatever the SSE handler
 * already appended to the `['stream-events', id]` cache (see
 * use-sse-stream-state.ts). Merge is idempotent (dedup by ts+level+message)
 * so a remount never duplicates or clobbers live events; SSE keeps appending
 * to the same key afterwards. Client-side ring of 500.
 */
export function useStreamEvents(streamId: string): UseQueryResult<StreamEventPayload[]> {
  const queryClient = useQueryClient();
  return useQuery<StreamEventPayload[]>({
    queryKey: ['stream-events', streamId],
    queryFn: async () => {
      const backfill = await apiGet<StreamEventPayload[]>(`/streams/${streamId}/events?limit=200`);
      const live = queryClient.getQueryData<StreamEventPayload[]>(['stream-events', streamId]) ?? [];
      const seen = new Set<string>();
      const merged: StreamEventPayload[] = [];
      for (const event of [...backfill, ...live].sort((a, b) => a.ts - b.ts)) {
        const key = eventKey(event);
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(event);
      }
      return merged.slice(-MAX_EVENTS);
    },
    staleTime: Infinity, // SSE keeps it fresh after the initial backfill.
    refetchOnMount: 'always', // …but a remount re-syncs history (idempotent merge).
  });
}

import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { RuntimeDto } from '@shared/stream-types';
import type { SseMessage, StreamEventPayload } from '@shared/sse-types';
import { SseClient, type SseConnectionStatus } from '@/lib/sse-client';

/** Runtime state per stream id — SSE is the source of truth, REST only seeds. */
export type RuntimeMap = Record<string, RuntimeDto>;

const MAX_EVENTS_PER_STREAM = 500; // client-side ring, matches use-stream-events.ts

const SseStatusContext = createContext<SseConnectionStatus>('reconnecting');

/** Connection status for the header LIVE / RECONNECTING… indicator (§5.10). */
export function useSseStatus(): SseConnectionStatus {
  return useContext(SseStatusContext);
}

function applyMessage(queryClient: QueryClient, msg: SseMessage): void {
  switch (msg.type) {
    case 'snapshot': {
      const map: RuntimeMap = {};
      for (const stream of msg.streams) map[stream.id] = stream;
      queryClient.setQueryData<RuntimeMap>(['runtime'], map);
      break;
    }
    case 'stream-state': {
      queryClient.setQueryData<RuntimeMap>(['runtime'], (old) => ({ ...old, [msg.stream.id]: msg.stream }));
      break;
    }
    case 'stream-event': {
      const { type: _type, ...payload } = msg;
      queryClient.setQueryData<StreamEventPayload[]>(['stream-events', payload.streamId], (old) =>
        [...(old ?? []), payload].slice(-MAX_EVENTS_PER_STREAM),
      );
      break;
    }
    case 'system': {
      if (msg.mediamtx === 'down') {
        toast.error('MediaMTX is unreachable', { id: 'mediamtx', description: 'Stream states may be stale until it recovers.' });
      } else {
        toast.success('MediaMTX is back up', { id: 'mediamtx', duration: 4000 });
      }
      break;
    }
    case 'heartbeat':
      break; // Watchdog reset happens inside SseClient.
  }
}

/**
 * Opens the single app-wide SSE connection and patches the TanStack Query
 * cache (`['runtime']`, `['stream-events', id]`) from live messages.
 * Exposes connection status via context for the header indicator.
 */
export function SseProvider({ children }: { children: ReactNode }): ReactElement {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SseConnectionStatus>('reconnecting');
  const clientRef = useRef<SseClient | null>(null);

  useEffect(() => {
    const client = new SseClient({
      onMessage: (msg) => applyMessage(queryClient, msg),
      onStatusChange: setStatus,
    });
    clientRef.current = client;
    client.connect();
    return () => client.close();
  }, [queryClient]);

  return createElement(SseStatusContext.Provider, { value: status }, children);
}

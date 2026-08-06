import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { SystemInfoResponse } from '@shared/api-types';
import { apiGet } from '@/lib/api-client';

/** `GET /api/system` — host/ports/limits; effectively static, cached for the session. */
export function useSystemInfo(): UseQueryResult<SystemInfoResponse> {
  return useQuery<SystemInfoResponse>({
    queryKey: ['system'],
    queryFn: () => apiGet('/system'),
    staleTime: Infinity,
  });
}

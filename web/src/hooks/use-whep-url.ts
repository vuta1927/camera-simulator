import { useSystemInfo } from '@/hooks/use-system-info';

export interface WhepUrls {
  /** Direct MediaMTX endpoint (`http://host:8889/path/whep`) — null until /api/system loads. */
  whepUrl: string | null;
  /** Same-origin Fastify proxy path, used as a CORS fallback (needs WHEP_PROXY=1 server-side). */
  fallbackUrl: string;
}

/** Builds the WHEP endpoints for a stream path from `/api/system`. */
export function useWhepUrl(path: string): WhepUrls {
  const system = useSystemInfo();
  return {
    whepUrl: system.data ? `${system.data.whepBase}/${path}/whep` : null,
    fallbackUrl: `/whep/${path}`,
  };
}

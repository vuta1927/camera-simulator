import type { FastifyInstance, FastifyReply } from 'fastify';
import { env } from '../config/env';
import { mediamtxHost } from '../mediamtx/control-api-client';

/** Headers worth forwarding back from MediaMTX's WHEP endpoint. */
const RESPONSE_HEADERS = ['content-type', 'location', 'etag'] as const;

/**
 * Same-origin reverse proxy for MediaMTX's WHEP endpoint, enabled with
 * `WHEP_PROXY=1`. Fallback for setups where the browser cannot reach :8889
 * directly (CORS-stripping proxies, firewalled ports):
 *
 *   POST   /whep/:path            → POST   http://127.0.0.1:8889/:path/whep
 *   DELETE /whep/:path/:session   → DELETE http://127.0.0.1:8889/:path/whep/:session
 *
 * The `Location` header is rewritten so the browser DELETEs back through the
 * proxy. Note: WHEP only carries SDP — media itself still flows over WebRTC
 * UDP/ICE directly to MediaMTX, this proxies signalling only.
 */
export async function whepProxyPlugin(app: FastifyInstance): Promise<void> {
  // WHEP bodies are `application/sdp` — Fastify has no parser for it by default.
  app.addContentTypeParser('application/sdp', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  const upstreamBase = `http://${mediamtxHost()}:${env.WEBRTC_PORT}`;

  async function forward(
    method: 'POST' | 'DELETE',
    upstreamPath: string,
    body: string | undefined,
    reply: FastifyReply,
  ): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`${upstreamBase}${upstreamPath}`, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/sdp' } : undefined,
        body,
      });
    } catch {
      reply.status(502).send({ error: { code: 'WHEP_UPSTREAM_DOWN', message: 'MediaMTX WHEP endpoint is unreachable' } });
      return;
    }

    reply.status(res.status);
    for (const name of RESPONSE_HEADERS) {
      const value = res.headers.get(name);
      if (!value) continue;
      if (name === 'location') {
        // MediaMTX answers with `/:path/whep/:session` — rewrite into proxy space.
        const rewritten = value.replace(/^\/(.+)\/whep\//, '/whep/$1/');
        reply.header('location', rewritten);
      } else {
        reply.header(name, value);
      }
    }
    reply.send(await res.text());
  }

  app.post<{ Params: { path: string } }>('/whep/:path', async (request, reply) => {
    await forward('POST', `/${encodeURIComponent(request.params.path)}/whep`, request.body as string, reply);
  });

  app.delete<{ Params: { path: string; session: string } }>('/whep/:path/:session', async (request, reply) => {
    const { path, session } = request.params;
    await forward('DELETE', `/${encodeURIComponent(path)}/whep/${encodeURIComponent(session)}`, undefined, reply);
  });
}

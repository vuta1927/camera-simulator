import { env } from '../config/env';

const TIMEOUT_MS = 3000;

/** Thrown when the MediaMTX control API cannot be reached at all (connection refused, timeout, DNS). */
export class MediamtxUnavailableError extends Error {
  constructor(cause: unknown) {
    super(`MediaMTX control API unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'MediamtxUnavailableError';
  }
}

/** Thrown when MediaMTX responded but with a non-success status the caller didn't special-case. */
export class MediamtxApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown, message: string) {
    super(message);
    this.name = 'MediamtxApiError';
    this.status = status;
    this.body = body;
  }
}

export interface AuthPermission {
  action: 'publish' | 'read' | 'playback' | 'api' | 'metrics' | 'pprof';
  path?: string;
}

export interface AuthInternalUser {
  user: string;
  pass: string;
  ips: string[];
  permissions: AuthPermission[];
}

/** Fields we actually read/write on `GlobalConf` — the real object has ~80 config keys we never touch. */
export interface GlobalConfig {
  authInternalUsers?: AuthInternalUser[];
  [key: string]: unknown;
}

/** Subset of the `Path` schema (v3 `/paths/list`) this app relies on — see `api/openapi.yaml` in mediamtx v1.20.0. */
export interface MediamtxPathListItem {
  name: string;
  confName: string;
  ready: boolean;
  online: boolean;
  readers: unknown[];
}

interface PathsListResponse {
  itemCount: number;
  pageCount: number;
  items: MediamtxPathListItem[];
}

/** `MEDIAMTX_API_URL` overrides the target in unmanaged mode (Docker Compose, `MEDIAMTX_MANAGED=0`); managed mode always talks to localhost. */
function baseUrl(): string {
  if (env.MEDIAMTX_MANAGED === '0' && env.MEDIAMTX_API_URL) return env.MEDIAMTX_API_URL;
  return `http://127.0.0.1:${env.MEDIAMTX_API_PORT}`;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function request(method: string, urlPath: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${urlPath}`, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new MediamtxUnavailableError(err);
  }
  const text = await res.text();
  return { status: res.status, json: text.length > 0 ? safeJsonParse(text) : null };
}

/** Large page size keeps the common case (<1000 paths) to a single request per 1s poller tick. */
const PATHS_PAGE_SIZE = 1000;
/** Hard cap on the page loop — bounds the fetch even if MediaMTX reports a bogus `pageCount`. */
const MAX_LIST_PAGES = 20;

/**
 * `GET /v3/paths/list` — fetches ALL pages, not just the first (mediamtx
 * defaults to 100 items/page; >100 streams would otherwise silently
 * mis-report status). `page` is 0-based per the mediamtx v3 OpenAPI spec;
 * the by-name dedupe below additionally makes the loop correct even under
 * 1-based indexing (a duplicated page collapses, the loop terminates on
 * `itemCount`/empty-page/`MAX_LIST_PAGES`).
 */
export async function listPaths(): Promise<MediamtxPathListItem[]> {
  const byName = new Map<string, MediamtxPathListItem>();
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const { status, json } = await request('GET', `/v3/paths/list?itemsPerPage=${PATHS_PAGE_SIZE}&page=${page}`);
    if (status !== 200) throw new MediamtxApiError(status, json, `listPaths failed with status ${status}`);
    const resp = json as PathsListResponse;
    const items = resp.items ?? [];
    if (items.length === 0) break;
    for (const item of items) byName.set(item.name, item);
    if (byName.size >= (resp.itemCount ?? 0)) break;
    if (page + 1 >= (resp.pageCount ?? 1)) break;
  }
  return [...byName.values()];
}

/** `GET /v3/config/paths/get/{name}` — returns `null` on 404 (path not configured) instead of throwing. */
export async function getPathConfig(name: string): Promise<unknown | null> {
  const { status, json } = await request('GET', `/v3/config/paths/get/${encodeURIComponent(name)}`);
  if (status === 404) return null;
  if (status !== 200) throw new MediamtxApiError(status, json, `getPathConfig(${name}) failed with status ${status}`);
  return json;
}

/**
 * `POST /v3/config/paths/add/{name}` — NOT idempotent on mediamtx v1.20.0:
 * re-adding an existing path returns 400. On 400 we confirm via
 * `getPathConfig`: if the path already exists, treat as success; if it
 * genuinely doesn't, the 400 is a real validation error and we rethrow it.
 * Never blind-retry an add.
 */
export async function addPath(name: string, conf: Record<string, unknown>): Promise<void> {
  const { status, json } = await request('POST', `/v3/config/paths/add/${encodeURIComponent(name)}`, conf);
  if (status === 200) return;
  if (status === 400) {
    const existing = await getPathConfig(name);
    if (existing !== null) return;
  }
  throw new MediamtxApiError(status, json, `addPath(${name}) failed with status ${status}`);
}

/** `PATCH /v3/config/paths/patch/{name}`. */
export async function patchPath(name: string, conf: Record<string, unknown>): Promise<void> {
  const { status, json } = await request('PATCH', `/v3/config/paths/patch/${encodeURIComponent(name)}`, conf);
  if (status !== 200) throw new MediamtxApiError(status, json, `patchPath(${name}) failed with status ${status}`);
}

/** `DELETE /v3/config/paths/delete/{name}` — 404 (already gone) is treated as success. */
export async function deletePath(name: string): Promise<void> {
  const { status, json } = await request('DELETE', `/v3/config/paths/delete/${encodeURIComponent(name)}`);
  if (status === 200 || status === 404) return;
  throw new MediamtxApiError(status, json, `deletePath(${name}) failed with status ${status}`);
}

/** `GET /v3/config/global/get`. */
export async function getGlobalConfig(): Promise<GlobalConfig> {
  const { status, json } = await request('GET', '/v3/config/global/get');
  if (status !== 200) throw new MediamtxApiError(status, json, `getGlobalConfig failed with status ${status}`);
  return json as GlobalConfig;
}

/**
 * `PATCH /v3/config/global/patch` — applied live, mediamtx stays up
 * (spike-verified on v1.20.0). Callers must send a full replacement of any
 * array field they include (e.g. `authInternalUsers`) — this is a merge at
 * the top-level key, not a deep merge.
 */
export async function patchGlobal(conf: Partial<GlobalConfig>): Promise<void> {
  const { status, json } = await request('PATCH', '/v3/config/global/patch', conf);
  if (status !== 200) throw new MediamtxApiError(status, json, `patchGlobal failed with status ${status}`);
}

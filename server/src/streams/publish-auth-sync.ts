import { env } from '../config/env';
import { db } from '../db/client';
import { streams } from '../db/schema';
import { patchGlobal, type AuthInternalUser, type AuthPermission } from '../mediamtx/control-api-client';
import { logger } from '../utils/logger';
import { previewPathFor } from './whep-preview-path';

const log = logger.child('[publish-auth]');

/** Loopback-only, matching MediaMTX v1.20.0's own default config — correct only when the app and mediamtx share a loopback interface (native/managed mode). */
const NATIVE_API_METRICS_IPS = ['127.0.0.1', '::1'];

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface AuthedStream {
  path: string;
  publishUser: string;
  publishPass: string;
}

/**
 * Pure builder for the full `authInternalUsers` array. The app owns this
 * array entirely and always regenerates it from scratch — never merges
 * in-place.
 *
 * The plan's spec called for excluding auth'd paths from the anonymous
 * `any` user via a negative-lookahead regex (`~^(?!(a|b)$).*`). Live-tested
 * against the pinned mediamtx v1.20.0 binary, that does NOT work: mediamtx's
 * path-matching regex runs through Go's `regexp` package (RE2), which does
 * not support lookaround at all. An uncompilable pattern matches nothing,
 * silently denying anonymous publish to *every* path — including ones that
 * were never auth'd. Confirmed with a live ffmpeg publish against a path
 * with no publish credentials configured: 401 Unauthorized.
 *
 * Fix: enumerate the complement instead of excluding via lookahead — list
 * every *non*-auth'd known path as a positive alternation
 * (`~^(open1|open2)$`), which RE2 supports natively. Since MediaMTX also
 * rejects publishes to any path that was never registered via `addPath`
 * (independent of auth), enumerating only currently-known stream paths is
 * behaviorally equivalent to "allow all except auth'd" for this app.
 */
export function buildAuthInternalUsers(
  allPaths: string[],
  authedStreams: AuthedStream[],
  apiMetricsIps: string[] = NATIVE_API_METRICS_IPS,
): AuthInternalUser[] {
  const authedPathSet = new Set(authedStreams.map((s) => s.path));
  const openPaths = allPaths.filter((p) => !authedPathSet.has(p));

  const permissions: AuthPermission[] = [{ action: 'read' }, { action: 'playback' }];
  if (authedPathSet.size === 0) {
    // No stream has publish auth configured — unrestricted, matches mediamtx's own default.
    permissions.push({ action: 'publish' });
  } else if (openPaths.length > 0) {
    permissions.push({ action: 'publish', path: `~^(${openPaths.map(escapeRegexLiteral).join('|')})$` });
  }
  // else: every known path is auth'd — anonymous publish permission omitted entirely (denied everywhere).

  const anyUser: AuthInternalUser = { user: 'any', pass: '', ips: [], permissions };

  // api/metrics localhost entry from MediaMTX v1.20.0's own default config —
  // always re-emitted so a full-array replacement never clobbers the app's
  // own access to `/v3/*`. `apiMetricsIps` defaults to loopback-only
  // (native/managed mode); callers pass `[]` when the app reaches mediamtx
  // from a different host/container (Docker unmanaged mode) — see
  // `syncPublishAuth` below.
  const apiMetricsUser: AuthInternalUser = {
    user: 'any',
    pass: '',
    ips: apiMetricsIps,
    permissions: [{ action: 'api' }, { action: 'metrics' }, { action: 'pprof' }],
  };

  // Two streams sharing the same publishUser (different passwords/paths) is
  // never deduplicated or suffixed here, and doesn't need to be: live-tested
  // against the pinned mediamtx v1.20.0 binary, `authInternalUsers` is not
  // first-match-by-username — mediamtx checks every entry whose `user`
  // matches and accepts the connection if *any* of them also matches the
  // supplied password AND grants the requested path's permission. A publish
  // with (dupUser, passB) to a path only the second dupUser entry grants
  // succeeds even though an earlier entry has the same username with a
  // different password.
  const perStreamUsers: AuthInternalUser[] = authedStreams.map((s) => ({
    user: s.publishUser,
    pass: s.publishPass,
    ips: [],
    permissions: [{ action: 'publish', path: s.path }],
  }));

  return [anyUser, apiMetricsUser, ...perStreamUsers];
}

/**
 * Reads every stream's path (file and external — file-stream ffmpeg
 * processes also publish anonymously, so their paths must stay in the
 * anonymous allow-list once any stream has auth configured) plus which
 * ones have publish auth, rebuilds the full `authInternalUsers` array, and
 * applies it via one full-replacement PATCH. Call after any create/
 * update/delete of any stream (its path set changed) and once during boot
 * reconciliation. Failures are logged and rethrown — a silently-unapplied
 * auth change is worse than a visible one (it could leave an auth'd path
 * open to anonymous publish, or an unrelated stream unable to publish).
 */
export async function syncPublishAuth(): Promise<void> {
  const rows = await db
    .select({
      path: streams.path,
      publishUser: streams.publishUser,
      publishPass: streams.publishPass,
      whepPreviewTranscode: streams.whepPreviewTranscode,
    })
    .from(streams);

  // Preview paths go in the ANONYMOUS list only, never the authed list —
  // the preview publisher is the local unauthenticated preview ffmpeg. If a
  // preview path is missing here while any stream has auth, MediaMTX 401s
  // the preview publish and the preview silently never appears.
  const allPaths = rows.flatMap((r) => (r.whepPreviewTranscode ? [r.path, previewPathFor(r.path)] : [r.path]));
  const authedStreams: AuthedStream[] = rows
    .filter((r) => r.publishUser !== null)
    .map((r) => ({ path: r.path, publishUser: r.publishUser as string, publishPass: r.publishPass ?? '' }));

  // Docker unmanaged mode: the app calls the Control API from a different
  // container (a non-loopback IP on the compose network), so a loopback-only
  // api/metrics restriction would lock the app itself out of the very
  // endpoint used to apply this array — see docker/mediamtx.yml for the
  // matching bootstrap config applied before the app's first sync.
  const apiMetricsIps = env.MEDIAMTX_MANAGED === '0' ? [] : undefined;
  const authInternalUsers = buildAuthInternalUsers(allPaths, authedStreams, apiMetricsIps);

  try {
    await patchGlobal({ authInternalUsers });
  } catch (err) {
    log.error(`failed to sync publish auth: ${String(err)}`);
    throw err;
  }
}

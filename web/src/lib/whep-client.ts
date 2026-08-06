/**
 * Minimal WHEP (WebRTC-HTTP Egress Protocol) client — no library needed.
 * 3-step handshake: recvonly offer → POST application/sdp → apply answer.
 */

export type WhepFailureKind =
  /** fetch threw — network down or CORS-blocked (candidate for proxy fallback). */
  | 'network'
  /** 404 — path exists but nothing is publishing yet. */
  | 'no-signal'
  /** any other non-2xx. */
  | 'http';

export class WhepError extends Error {
  constructor(
    readonly kind: WhepFailureKind,
    message: string,
  ) {
    super(message);
    this.name = 'WhepError';
  }
}

/**
 * Runs the WHEP handshake on a fresh RTCPeerConnection. Resolves with the
 * session resource URL (from the `Location` header, for DELETE teardown) or
 * null when the server did not provide one.
 */
export async function startWhepSession(url: string, pc: RTCPeerConnection, signal: AbortSignal): Promise<string | null> {
  pc.addTransceiver('video', { direction: 'recvonly' });
  pc.addTransceiver('audio', { direction: 'recvonly' });

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/sdp' },
      body: offer.sdp,
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new WhepError('network', `WHEP request to ${url} failed (network/CORS)`);
  }

  if (res.status === 404) throw new WhepError('no-signal', 'Path is not publishing yet');
  if (!res.ok) throw new WhepError('http', `WHEP endpoint answered HTTP ${res.status}`);

  const answerSdp = await res.text();
  await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });

  const location = res.headers.get('location');
  return location ? new URL(location, url).toString() : null;
}

/** Best-effort session teardown — fire-and-forget DELETE on the resource URL. */
export function deleteWhepSession(resourceUrl: string): void {
  void fetch(resourceUrl, { method: 'DELETE', keepalive: true }).catch(() => {
    // Teardown is best-effort; MediaMTX also GCs dead sessions on its own.
  });
}

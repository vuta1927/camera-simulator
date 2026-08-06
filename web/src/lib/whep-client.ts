/**
 * Minimal WHEP (WebRTC-HTTP Egress Protocol) client — no library needed.
 * 3-step handshake: recvonly offer → POST application/sdp → apply answer.
 */

export type WhepFailureKind =
  /** fetch threw — network down or CORS-blocked (candidate for proxy fallback). */
  | 'network'
  /** 404 — path exists but nothing is publishing yet. */
  | 'no-signal'
  /** non-2xx whose body points at codec/SDP negotiation (e.g. Firefox rejecting an H.264 profile). */
  | 'codec'
  /** this browser has no RTCPeerConnection at all. */
  | 'unsupported'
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
 * Waits (bounded) for ICE gathering to finish so the offer carries the
 * gathered candidates. Posting a zero-candidate offer relies on the server
 * doing trickle-less answering plus the browser tolerating late candidates —
 * Chrome copes, Firefox is fragile. Resolves immediately once
 * `iceGatheringState === 'complete'` (typically <100 ms on LAN).
 */
export function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs);
    function done(): void {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }
    function onChange(): void {
      if (pc.iceGatheringState === 'complete') done();
    }
    pc.addEventListener('icegatheringstatechange', onChange);
  });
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
  await waitForIceGathering(pc);

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/sdp' },
      // localDescription, not the original offer — includes gathered candidates.
      body: pc.localDescription?.sdp ?? offer.sdp,
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new WhepError('network', `WHEP request to ${url} failed (network/CORS)`);
  }

  if (res.status === 404) throw new WhepError('no-signal', 'Path is not publishing yet');
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (/codec|sdp|unsupported|profile/i.test(body)) {
      throw new WhepError('codec', `WHEP negotiation rejected (HTTP ${res.status}): ${body.slice(0, 120)}`);
    }
    throw new WhepError('http', `WHEP endpoint answered HTTP ${res.status}`);
  }

  const answerSdp = await res.text();
  try {
    await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
  } catch {
    // Firefox surfaces codec rejection here (answer applied fails), not as an HTTP error.
    throw new WhepError('codec', 'Failed to apply the SDP answer — codec negotiation rejected by this browser');
  }

  const location = res.headers.get('location');
  return location ? new URL(location, url).toString() : null;
}

/** Best-effort session teardown — fire-and-forget DELETE on the resource URL. */
export function deleteWhepSession(resourceUrl: string): void {
  void fetch(resourceUrl, { method: 'DELETE', keepalive: true }).catch(() => {
    // Teardown is best-effort; MediaMTX also GCs dead sessions on its own.
  });
}

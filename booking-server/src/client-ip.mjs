/** Peer addresses treated as the local reverse proxy. */
export const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Client IP. When the TCP peer is loopback (the local reverse proxy), the LAST X-Forwarded-For entry is used:
 * that is the hop the proxy sets or appends (`proxy_set_header X-Forwarded-For $remote_addr;`). Earlier
 * entries are supplied by the client and can be forged, so they must never drive rate limits or attribution.
 * @param {import('node:http').IncomingMessage} req
 * @returns {string}
 */
export function clientIp(req) {
  const remote = req.socket.remoteAddress ?? '';
  if (LOOPBACK_ADDRESSES.has(remote)) {
    const parts = String(req.headers['x-forwarded-for'] ?? '').split(',');
    const last = parts[parts.length - 1]?.trim();
    if (last) return last.slice(0, 64);
  }
  return remote || 'unknown';
}

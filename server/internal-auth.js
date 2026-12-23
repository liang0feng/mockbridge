import crypto from 'node:crypto';

export const INTERNAL_AUTH_HEADER = 'x-mockbridge-internal-token';
// Process-local secret for same-process service calls; it is never persisted or exposed.
export const INTERNAL_AUTH_TOKEN = crypto.randomBytes(32).toString('base64url');

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

export function isInternalRequest(req) {
  return (
    isLoopback(req.socket?.remoteAddress) &&
    safeEqual(req.headers[INTERNAL_AUTH_HEADER], INTERNAL_AUTH_TOKEN)
  );
}

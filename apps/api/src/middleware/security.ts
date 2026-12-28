import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.js';

const ALLOW_METHODS = 'GET, POST, OPTIONS';
const ALLOW_HEADERS = 'Content-Type, Authorization, X-Device-Id, X-Client-Platform';
const MAX_AGE_SECONDS = '600';

export function parseAllowedOrigins(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  for (const part of raw.split(',')) {
    const trimmed = part.trim().replace(/\/+$/, '');
    // Explicitly ignore wildcard '*' so only exact official origins are accepted
    if (trimmed && trimmed !== '*') {
      set.add(trimmed);
    }
  }
  return set;
}

function getSelfOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Strict exact-match CORS allowlist + security headers middleware.
 * Only official frontend, Capacitor mobile origins, and exact same-origin requests are allowed.
 */
export const strictCorsAndSecurity = createMiddleware<AppEnv>(async (c, next) => {
  const allowedOrigins = parseAllowedOrigins(c.env.ALLOWED_ORIGINS);
  const originHeader = c.req.header('Origin') ?? null;
  const normalizedOrigin = originHeader ? originHeader.trim().replace(/\/+$/, '') : null;
  const selfOrigin = getSelfOrigin(c.req.url);
  const isSameOrigin = normalizedOrigin !== null && selfOrigin !== null && normalizedOrigin === selfOrigin;
  const isCrossOriginAllowed = normalizedOrigin !== null && allowedOrigins.has(normalizedOrigin);

  c.set('allowedOrigins', allowedOrigins);
  c.set('requestOrigin', normalizedOrigin);
  c.set('selfOrigin', selfOrigin);

  // Baseline security headers on every response
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  c.header('Vary', 'Origin');

  // Enforce exact-match origin allowlist when Origin header is present (same-origin allowed for /docs Try it out)
  if (normalizedOrigin !== null) {
    if (!isSameOrigin && !isCrossOriginAllowed) {
      return c.json({ error: 'Origin tidak diizinkan' }, 403);
    }
    if (isCrossOriginAllowed) {
      c.header('Access-Control-Allow-Origin', normalizedOrigin);
      c.header('Access-Control-Allow-Credentials', 'true');
      c.header('Access-Control-Allow-Methods', ALLOW_METHODS);
      c.header('Access-Control-Allow-Headers', ALLOW_HEADERS);
      c.header('Access-Control-Max-Age', MAX_AGE_SECONDS);
    }
  }

  // Handle CORS preflight
  if (c.req.method === 'OPTIONS') {
    if (!isSameOrigin && !isCrossOriginAllowed) {
      return c.json({ error: 'Preflight origin tidak diizinkan' }, 403);
    }
    return c.body(null, 204);
  }

  await next();
});

/**
 * Additional CSRF guard for cookie-authenticated endpoints (/refresh, /logout).
 * When no explicit refreshToken is sent in JSON body, require Origin to match allowlist or exact same-origin.
 */
export function isOriginAllowed(
  origin: string | null,
  allowedOrigins: Set<string>,
  selfOrigin?: string | null,
): boolean {
  if (origin === null) return false;
  return (selfOrigin !== undefined && selfOrigin !== null && origin === selfOrigin) || allowedOrigins.has(origin);
}

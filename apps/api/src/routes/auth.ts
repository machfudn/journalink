import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { loginSchema, refreshSchema, registerSchema } from '@journalink/shared';
import type { AppEnv } from '../env.js';
import { hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto.js';
import { signAccessToken } from '../lib/jwt.js';
import { checkRateLimit } from '../lib/rateLimit.js';
import { requireAuth } from '../middleware/auth.js';
import { isOriginAllowed } from '../middleware/security.js';

const REFRESH_COOKIE_NAME = 'jl_refresh';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const AUTH_MAX_ATTEMPTS = 15;

export const authRoutes = new Hono<AppEnv>();

function getSameSite(raw?: string): 'Strict' | 'Lax' | 'None' {
  if (raw === 'Strict' || raw === 'None') return raw;
  return 'Lax';
}

function getClientIp(headerValue: string | undefined): string {
  return headerValue?.split(',')[0]?.trim() || 'unknown';
}

async function issueSession(
  db: D1Database,
  jwtSecret: string,
  user: { id: string; email: string; display_name: string; created_at: number },
  deviceId: string,
  familyId: string = crypto.randomUUID(),
) {
  const nowMs = Date.now();
  const rawRefresh = randomToken(32);
  const refreshHash = await sha256Hex(rawRefresh);
  const refreshId = crypto.randomUUID();
  const expiresAt = nowMs + REFRESH_TTL_MS;

  await db
    .prepare(
      `INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, device_id, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(refreshId, user.id, familyId, refreshHash, deviceId, expiresAt, nowMs)
    .run();

  const accessToken = await signAccessToken(user.id, user.email, jwtSecret, nowMs);
  return {
    accessToken,
    refreshToken: rawRefresh,
    refreshId,
    expiresAt,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      createdAt: user.created_at,
    },
  };
}

function setRefreshCookie(
  c: Parameters<typeof setCookie>[0],
  refreshToken: string,
  sameSite: 'Strict' | 'Lax' | 'None',
  isSecure: boolean,
) {
  setCookie(c, REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite,
    path: '/v1/auth',
    maxAge: Math.floor(REFRESH_TTL_MS / 1000),
  });
}

authRoutes.post('/register', async (c) => {
  const ip = getClientIp(c.req.header('CF-Connecting-IP'));
  const rl = await checkRateLimit(c.env.DB, `reg:${ip}`, AUTH_MAX_ATTEMPTS, AUTH_WINDOW_MS);
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSeconds));
    return c.json({ error: 'Terlalu banyak percobaan. Coba lagi nanti.' }, 429);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Data tidak valid', details: parsed.error.flatten() }, 400);
  }

  const { email, password, displayName, deviceId } = parsed.data;
  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) {
    return c.json({ error: 'Email sudah terdaftar' }, 409);
  }

  const nowMs = Date.now();
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(password);

  await c.env.DB.batch([
    c.env.DB.prepare(
      'INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(userId, email, passwordHash, displayName, nowMs),
    c.env.DB.prepare('INSERT INTO sync_counters (user_id, last_seq) VALUES (?, 0)').bind(userId),
  ]);

  const session = await issueSession(
    c.env.DB,
    c.env.JWT_SECRET,
    { id: userId, email, display_name: displayName, created_at: nowMs },
    deviceId ?? 'web',
  );

  const isSecure = c.req.url.startsWith('https://');
  setRefreshCookie(c, session.refreshToken, getSameSite(c.env.COOKIE_SAME_SITE), isSecure);

  return c.json(
    {
      accessToken: session.accessToken,
      refreshToken: c.req.header('X-Client-Platform') === 'android' ? session.refreshToken : undefined,
      user: session.user,
    },
    201,
  );
});

authRoutes.post('/login', async (c) => {
  const ip = getClientIp(c.req.header('CF-Connecting-IP'));
  const rl = await checkRateLimit(c.env.DB, `login:${ip}`, AUTH_MAX_ATTEMPTS, AUTH_WINDOW_MS);
  if (!rl.allowed) {
    c.header('Retry-After', String(rl.retryAfterSeconds));
    return c.json({ error: 'Terlalu banyak percobaan login. Coba lagi nanti.' }, 429);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Email atau password tidak valid' }, 400);
  }

  const { email, password, deviceId } = parsed.data;
  const user = await c.env.DB.prepare(
    'SELECT id, email, password_hash, display_name, created_at FROM users WHERE email = ?',
  )
    .bind(email)
    .first<{ id: string; email: string; password_hash: string; display_name: string; created_at: number }>();

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return c.json({ error: 'Email atau password salah' }, 401);
  }

  const session = await issueSession(c.env.DB, c.env.JWT_SECRET, user, deviceId ?? 'web');
  const isSecure = c.req.url.startsWith('https://');
  setRefreshCookie(c, session.refreshToken, getSameSite(c.env.COOKIE_SAME_SITE), isSecure);

  return c.json({
    accessToken: session.accessToken,
    refreshToken: c.req.header('X-Client-Platform') === 'android' ? session.refreshToken : undefined,
    user: session.user,
  });
});

authRoutes.post('/refresh', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = refreshSchema.safeParse(body);
  const bodyToken = parsed.success ? parsed.data.refreshToken : undefined;
  const cookieToken = getCookie(c, REFRESH_COOKIE_NAME);

  // Cookie-based refresh strictly requires an allowlisted Origin (CSRF protection)
  if (!bodyToken && cookieToken && !isOriginAllowed(c.get('requestOrigin'), c.get('allowedOrigins'))) {
    return c.json({ error: 'Origin tidak diizinkan untuk refresh cookie' }, 403);
  }

  const rawToken = bodyToken ?? cookieToken;
  if (!rawToken) {
    return c.json({ error: 'Refresh token tidak ditemukan' }, 401);
  }

  const tokenHash = await sha256Hex(rawToken);
  const stored = await c.env.DB.prepare(
    `SELECT id, user_id, family_id, device_id, expires_at, revoked_at, replaced_by_id
     FROM refresh_tokens WHERE token_hash = ?`,
  )
    .bind(tokenHash)
    .first<{
      id: string;
      user_id: string;
      family_id: string;
      device_id: string;
      expires_at: number;
      revoked_at: number | null;
      replaced_by_id: string | null;
    }>();

  const nowMs = Date.now();
  if (!stored) {
    return c.json({ error: 'Refresh token tidak valid' }, 401);
  }

  // Reuse detection: if an already-rotated or revoked token is presented again, revoke entire family!
  if (stored.revoked_at !== null || stored.replaced_by_id !== null) {
    await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL')
      .bind(nowMs, stored.family_id)
      .run();
    deleteCookie(c, REFRESH_COOKIE_NAME, { path: '/v1/auth' });
    return c.json({ error: 'Sesi dicabut karena deteksi penggunaan ulang token' }, 401);
  }

  if (stored.expires_at <= nowMs) {
    await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?').bind(nowMs, stored.id).run();
    deleteCookie(c, REFRESH_COOKIE_NAME, { path: '/v1/auth' });
    return c.json({ error: 'Refresh token kedaluwarsa' }, 401);
  }

  const user = await c.env.DB.prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?')
    .bind(stored.user_id)
    .first<{ id: string; email: string; display_name: string; created_at: number }>();

  if (!user) {
    return c.json({ error: 'Akun tidak ditemukan' }, 401);
  }

  const deviceId = (parsed.success && parsed.data.deviceId) || stored.device_id;
  const session = await issueSession(c.env.DB, c.env.JWT_SECRET, user, deviceId, stored.family_id);

  await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ?, replaced_by_id = ? WHERE id = ?')
    .bind(nowMs, session.refreshId, stored.id)
    .run();

  const isSecure = c.req.url.startsWith('https://');
  setRefreshCookie(c, session.refreshToken, getSameSite(c.env.COOKIE_SAME_SITE), isSecure);

  return c.json({
    accessToken: session.accessToken,
    refreshToken: c.req.header('X-Client-Platform') === 'android' ? session.refreshToken : undefined,
    user: session.user,
  });
});

authRoutes.post('/logout', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = refreshSchema.safeParse(body);
  const bodyToken = parsed.success ? parsed.data.refreshToken : undefined;
  const cookieToken = getCookie(c, REFRESH_COOKIE_NAME);

  if (!bodyToken && cookieToken && !isOriginAllowed(c.get('requestOrigin'), c.get('allowedOrigins'))) {
    return c.json({ error: 'Origin tidak diizinkan untuk logout cookie' }, 403);
  }

  const rawToken = bodyToken ?? cookieToken;
  if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    const stored = await c.env.DB.prepare('SELECT family_id FROM refresh_tokens WHERE token_hash = ?')
      .bind(tokenHash)
      .first<{ family_id: string }>();
    if (stored) {
      await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL')
        .bind(Date.now(), stored.family_id)
        .run();
    }
  }
  deleteCookie(c, REFRESH_COOKIE_NAME, { path: '/v1/auth' });
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const { userId } = c.get('auth');
  const user = await c.env.DB.prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; email: string; display_name: string; created_at: number }>();

  if (!user) {
    return c.json({ error: 'Akun tidak ditemukan' }, 404);
  }

  return c.json({
    user: {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      createdAt: user.created_at,
    },
  });
});

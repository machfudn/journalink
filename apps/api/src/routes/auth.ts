import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { loginSchema, refreshSchema, registerSchema } from '@journalink/shared';
import type { AppEnv } from '../env.js';
import { hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto.js';
import { signAccessToken } from '../lib/jwt.js';
import { checkRateLimit } from '../lib/rateLimit.js';
import { requireAuth } from '../middleware/auth.js';
import { isOriginAllowed } from '../middleware/security.js';
import {
  AuthSessionResponseSchema,
  ClientPlatformHeaderSchema,
  ErrorResponseSchema,
  LoginRequestSchema,
  MeResponseSchema,
  OkResponseSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
} from '../openapi/schemas.js';

const REFRESH_COOKIE_NAME = 'jl_refresh';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days sliding window
const REFRESH_ABSOLUTE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days absolute max
const ROTATION_GRACE_MS = 20 * 1000; // 20s grace window for multi-tab / network retry races
const TOKEN_CLEANUP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // keep expired/revoked rows 7 days for forensics
const AUTH_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const AUTH_MAX_ATTEMPTS = 15;

export const authRoutes = new OpenAPIHono<AppEnv>();

function getSameSite(raw?: string): 'Strict' | 'Lax' | 'None' {
  if (raw === 'Strict' || raw === 'None') return raw;
  return 'Lax';
}

function getClientIp(headerValue: string | undefined): string {
  return headerValue?.split(',')[0]?.trim() || 'unknown';
}

function scheduleTokenCleanup(c: Parameters<typeof setCookie>[0], db: D1Database, nowMs: number) {
  const cutoff = nowMs - TOKEN_CLEANUP_RETENTION_MS;
  const task = db
    .prepare(
      'DELETE FROM refresh_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)',
    )
    .bind(cutoff, cutoff)
    .run()
    .catch(() => {});

  try {
    c.executionCtx?.waitUntil(task);
  } catch {
    // executionCtx is unavailable in direct app.request() unit tests
  }
}

async function issueSession(
  db: D1Database,
  jwtSecret: string,
  user: { id: string; email: string; display_name: string; created_at: number },
  deviceId: string,
  familyId: string = crypto.randomUUID(),
  familyExpiresAt?: number,
) {
  const nowMs = Date.now();
  const rawRefresh = randomToken(32);
  const refreshHash = await sha256Hex(rawRefresh);
  const refreshId = crypto.randomUUID();
  const effectiveFamilyExpiresAt = familyExpiresAt ?? nowMs + REFRESH_ABSOLUTE_TTL_MS;
  const expiresAt = Math.min(nowMs + REFRESH_TTL_MS, effectiveFamilyExpiresAt);

  await db
    .prepare(
      `INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, device_id, expires_at, family_expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(refreshId, user.id, familyId, refreshHash, deviceId, expiresAt, effectiveFamilyExpiresAt, nowMs)
    .run();

  const accessToken = await signAccessToken(user.id, user.email, jwtSecret, nowMs);
  return {
    accessToken,
    refreshToken: rawRefresh,
    refreshId,
    expiresAt,
    familyExpiresAt: effectiveFamilyExpiresAt,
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
  expiresAtMs: number,
) {
  const maxAge = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
  setCookie(c, REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite,
    path: '/v1/auth',
    maxAge,
  });
}

const registerRoute = createRoute({
  method: 'post',
  path: '/register',
  tags: ['Auth'],
  summary: 'Registrasi akun pengguna baru',
  description:
    'Membuat akun pengguna baru, menginisialisasi counter sinkronisasi, menerbitkan access token JWT, dan menyetel cookie HttpOnly `jl_refresh`.',
  request: {
    headers: ClientPlatformHeaderSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: RegisterRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'Akun berhasil dibuat dan sesi aktif diterbitkan',
      content: { 'application/json': { schema: AuthSessionResponseSchema } },
    },
    400: {
      description: 'Data registrasi tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Email sudah terdaftar',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Terlalu banyak percobaan registrasi (rate limit)',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authRoutes.openapi(
  registerRoute,
  async (c) => {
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
    setRefreshCookie(c, session.refreshToken, getSameSite(c.env.COOKIE_SAME_SITE), isSecure, session.expiresAt);
    scheduleTokenCleanup(c, c.env.DB, nowMs);

    return c.json(
      {
        accessToken: session.accessToken,
        refreshToken: c.req.header('X-Client-Platform') === 'android' ? session.refreshToken : undefined,
        user: session.user,
      },
      201,
    );
  },
  (result, c) => {
    if (!result.success) {
      return c.json({ error: 'Data tidak valid', details: result.error.flatten() }, 400);
    }
  },
);

const loginRoute = createRoute({
  method: 'post',
  path: '/login',
  tags: ['Auth'],
  summary: 'Login pengguna',
  description:
    'Memverifikasi email & password, menerbitkan access token JWT, dan menyetel cookie HttpOnly `jl_refresh`.',
  request: {
    headers: ClientPlatformHeaderSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: LoginRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Login berhasil',
      content: { 'application/json': { schema: AuthSessionResponseSchema } },
    },
    400: {
      description: 'Format email atau password tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Email atau password salah',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Terlalu banyak percobaan login (rate limit)',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authRoutes.openapi(
  loginRoute,
  async (c) => {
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
    setRefreshCookie(c, session.refreshToken, getSameSite(c.env.COOKIE_SAME_SITE), isSecure, session.expiresAt);
    scheduleTokenCleanup(c, c.env.DB, Date.now());

    return c.json(
      {
        accessToken: session.accessToken,
        refreshToken: c.req.header('X-Client-Platform') === 'android' ? session.refreshToken : undefined,
        user: session.user,
      },
      200,
    );
  },
  (result, c) => {
    if (!result.success) {
      return c.json({ error: 'Email atau password tidak valid' }, 400);
    }
  },
);

const refreshRoute = createRoute({
  method: 'post',
  path: '/refresh',
  tags: ['Auth'],
  summary: 'Rotasi refresh token dan terbitkan access token baru',
  description:
    'Memperbarui access token menggunakan refresh token dari body JSON (Android) atau cookie HttpOnly `jl_refresh` (web). Memiliki deteksi penggunaan ulang token dan grace window 20 detik untuk multi-tab.',
  security: [{}, { RefreshCookie: [] }],
  request: {
    headers: ClientPlatformHeaderSchema,
    body: {
      required: false,
      content: { 'application/json': { schema: RefreshRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Token berhasil dirotasi',
      content: { 'application/json': { schema: AuthSessionResponseSchema } },
    },
    401: {
      description: 'Refresh token tidak ditemukan, tidak valid, dicabut, atau kedaluwarsa',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Origin tidak diizinkan untuk refresh berbasis cookie',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Rotasi token sedang berlangsung oleh tab lain (grace window)',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authRoutes.openAPIRegistry.registerPath(refreshRoute);
authRoutes.post('/refresh', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = refreshSchema.safeParse(body);
  const bodyToken = parsed.success ? parsed.data.refreshToken : undefined;
  const cookieToken = getCookie(c, REFRESH_COOKIE_NAME);

  // Cookie-based refresh strictly requires an allowlisted Origin or exact same-origin (CSRF protection)
  if (
    !bodyToken &&
    cookieToken &&
    !isOriginAllowed(c.get('requestOrigin'), c.get('allowedOrigins'), c.get('selfOrigin'))
  ) {
    return c.json({ error: 'Origin tidak diizinkan untuk refresh cookie' }, 403);
  }

  const rawToken = bodyToken ?? cookieToken;
  if (!rawToken) {
    return c.json({ error: 'Refresh token tidak ditemukan', code: 'SESSION_EXPIRED' }, 401);
  }

  const tokenHash = await sha256Hex(rawToken);
  const stored = await c.env.DB.prepare(
    `SELECT id, user_id, family_id, device_id, expires_at, family_expires_at, revoked_at, replaced_by_id, created_at
     FROM refresh_tokens WHERE token_hash = ?`,
  )
    .bind(tokenHash)
    .first<{
      id: string;
      user_id: string;
      family_id: string;
      device_id: string;
      expires_at: number;
      family_expires_at: number | null;
      revoked_at: number | null;
      replaced_by_id: string | null;
      created_at: number;
    }>();

  const nowMs = Date.now();
  if (!stored) {
    return c.json({ error: 'Refresh token tidak valid', code: 'SESSION_EXPIRED' }, 401);
  }

  // Rotation grace window: tolerate concurrent multi-tab refreshes / slow network retries within 20s
  if (
    stored.replaced_by_id !== null &&
    stored.revoked_at !== null &&
    nowMs - stored.revoked_at <= ROTATION_GRACE_MS
  ) {
    return c.json(
      { error: 'Sesi sedang diperbarui oleh tab lain', code: 'TOKEN_ROTATION_IN_FLIGHT' },
      409,
    );
  }

  // Reuse detection: if an already-rotated or revoked token is presented outside grace window, revoke entire family
  if (stored.revoked_at !== null || stored.replaced_by_id !== null) {
    await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL')
      .bind(nowMs, stored.family_id)
      .run();
    deleteCookie(c, REFRESH_COOKIE_NAME, { path: '/v1/auth' });
    return c.json(
      { error: 'Sesi dicabut karena deteksi penggunaan ulang token', code: 'TOKEN_REVOKED' },
      401,
    );
  }

  const effectiveFamilyExpiresAt =
    stored.family_expires_at ?? stored.created_at + REFRESH_ABSOLUTE_TTL_MS;

  if (stored.expires_at <= nowMs || effectiveFamilyExpiresAt <= nowMs) {
    await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?').bind(nowMs, stored.id).run();
    deleteCookie(c, REFRESH_COOKIE_NAME, { path: '/v1/auth' });
    return c.json({ error: 'Sesi berakhir. Silakan login ulang.', code: 'SESSION_EXPIRED' }, 401);
  }

  const user = await c.env.DB.prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?')
    .bind(stored.user_id)
    .first<{ id: string; email: string; display_name: string; created_at: number }>();

  if (!user) {
    return c.json({ error: 'Akun tidak ditemukan', code: 'SESSION_EXPIRED' }, 401);
  }

  const deviceId = (parsed.success && parsed.data.deviceId) || stored.device_id;
  const session = await issueSession(
    c.env.DB,
    c.env.JWT_SECRET,
    user,
    deviceId,
    stored.family_id,
    effectiveFamilyExpiresAt,
  );

  await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ?, replaced_by_id = ? WHERE id = ?')
    .bind(nowMs, session.refreshId, stored.id)
    .run();

  const isSecure = c.req.url.startsWith('https://');
  setRefreshCookie(c, session.refreshToken, getSameSite(c.env.COOKIE_SAME_SITE), isSecure, session.expiresAt);
  scheduleTokenCleanup(c, c.env.DB, nowMs);

  return c.json(
    {
      accessToken: session.accessToken,
      refreshToken: c.req.header('X-Client-Platform') === 'android' ? session.refreshToken : undefined,
      user: session.user,
    },
    200,
  );
});

const logoutRoute = createRoute({
  method: 'post',
  path: '/logout',
  tags: ['Auth'],
  summary: 'Logout dan cabut keluarga refresh token',
  description:
    'Mencabut seluruh refresh token aktif dalam satu familyId dan menghapus cookie `jl_refresh`.',
  security: [{}, { RefreshCookie: [] }],
  request: {
    body: {
      required: false,
      content: { 'application/json': { schema: RefreshRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Logout berhasil',
      content: { 'application/json': { schema: OkResponseSchema } },
    },
    403: {
      description: 'Origin tidak diizinkan untuk logout berbasis cookie',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authRoutes.openAPIRegistry.registerPath(logoutRoute);
authRoutes.post('/logout', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = refreshSchema.safeParse(body);
  const bodyToken = parsed.success ? parsed.data.refreshToken : undefined;
  const cookieToken = getCookie(c, REFRESH_COOKIE_NAME);

  if (
    !bodyToken &&
    cookieToken &&
    !isOriginAllowed(c.get('requestOrigin'), c.get('allowedOrigins'), c.get('selfOrigin'))
  ) {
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
  return c.json({ ok: true as const }, 200);
});

const meRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['Auth'],
  summary: 'Ambil profil pengguna saat ini',
  description: 'Mengembalikan data profil pengguna berdasarkan JWT access token yang dikirim di header Authorization.',
  middleware: [requireAuth] as const,
  security: [{ BearerAuth: [] }],
  responses: {
    200: {
      description: 'Profil pengguna ditemukan',
      content: { 'application/json': { schema: MeResponseSchema } },
    },
    401: {
      description: 'Autentikasi diperlukan atau token tidak valid/kedaluwarsa',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Akun tidak ditemukan',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authRoutes.openapi(meRoute, async (c) => {
  const { userId } = c.get('auth');
  const user = await c.env.DB.prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; email: string; display_name: string; created_at: number }>();

  if (!user) {
    return c.json({ error: 'Akun tidak ditemukan' }, 404);
  }

  return c.json(
    {
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        createdAt: user.created_at,
      },
    },
    200,
  );
});

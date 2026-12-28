import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.js';
import { verifyAccessToken } from '../lib/jwt.js';

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Autentikasi diperlukan' }, 401);
  }
  const token = authHeader.slice(7).trim();
  const payload = await verifyAccessToken(token, c.env.JWT_SECRET);
  if (!payload) {
    return c.json({ error: 'Token tidak valid atau kedaluwarsa' }, 401);
  }
  c.set('auth', { userId: payload.sub, email: payload.email });
  await next();
});

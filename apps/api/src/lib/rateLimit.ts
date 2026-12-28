export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Lightweight D1-backed fixed-window rate limiter for auth endpoints.
 */
export async function checkRateLimit(
  db: D1Database,
  key: string,
  maxAttempts: number,
  windowMs: number,
  nowMs = Date.now(),
): Promise<RateLimitResult> {
  const row = await db
    .prepare('SELECT count, reset_at FROM auth_rate_limits WHERE key = ?')
    .bind(key)
    .first<{ count: number; reset_at: number }>();

  if (!row || row.reset_at <= nowMs) {
    const resetAt = nowMs + windowMs;
    await db
      .prepare(
        'INSERT INTO auth_rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
      )
      .bind(key, resetAt)
      .run();
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (row.count >= maxAttempts) {
    const retryAfterSeconds = Math.max(1, Math.ceil((row.reset_at - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  await db.prepare('UPDATE auth_rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
  return { allowed: true, retryAfterSeconds: 0 };
}

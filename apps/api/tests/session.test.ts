import { describe, expect, it } from 'vitest';
import { app } from '../src/index.js';
import { sha256Hex } from '../src/lib/crypto.js';
import type { Env } from '../src/env.js';

interface RefreshRow {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: string;
  device_id: string;
  expires_at: number;
  family_expires_at: number | null;
  revoked_at: number | null;
  replaced_by_id: string | null;
  created_at: number;
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  created_at: number;
}

function createMockDb(initialTokens: RefreshRow[], initialUsers: UserRow[]) {
  const tokens = initialTokens.map((r) => ({ ...r }));
  const users = initialUsers.map((u) => ({ ...u }));

  const db = {
    tokens,
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...params: unknown[]) {
          args = params;
          return stmt;
        },
        async first<T>() {
          if (sql.includes('FROM refresh_tokens WHERE token_hash = ?')) {
            const hash = args[0] as string;
            return (tokens.find((t) => t.token_hash === hash) ?? null) as T | null;
          }
          if (sql.includes('FROM users WHERE id = ?')) {
            const id = args[0] as string;
            return (users.find((u) => u.id === id) ?? null) as T | null;
          }
          return null;
        },
        async run() {
          if (sql.startsWith('INSERT INTO refresh_tokens')) {
            const [
              id,
              user_id,
              family_id,
              token_hash,
              device_id,
              expires_at,
              family_expires_at,
              created_at,
            ] = args as [string, string, string, string, string, number, number, number];
            tokens.push({
              id,
              user_id,
              family_id,
              token_hash,
              device_id,
              expires_at,
              family_expires_at,
              revoked_at: null,
              replaced_by_id: null,
              created_at,
            });
          } else if (
            sql.includes('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL')
          ) {
            const [revokedAt, familyId] = args as [number, string];
            for (const t of tokens) {
              if (t.family_id === familyId && t.revoked_at === null) {
                t.revoked_at = revokedAt;
              }
            }
          } else if (sql.includes('UPDATE refresh_tokens SET revoked_at = ?, replaced_by_id = ? WHERE id = ?')) {
            const [revokedAt, replacedById, id] = args as [number, string, string];
            const row = tokens.find((t) => t.id === id);
            if (row) {
              row.revoked_at = revokedAt;
              row.replaced_by_id = replacedById;
            }
          } else if (sql.includes('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?')) {
            const [revokedAt, id] = args as [number, string];
            const row = tokens.find((t) => t.id === id);
            if (row) row.revoked_at = revokedAt;
          } else if (sql.startsWith('DELETE FROM refresh_tokens')) {
            const [expCutoff, revCutoff] = args as [number, number];
            for (let i = tokens.length - 1; i >= 0; i--) {
              const t = tokens[i]!;
              if (t.expires_at < expCutoff || (t.revoked_at !== null && t.revoked_at < revCutoff)) {
                tokens.splice(i, 1);
              }
            }
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };

  return db as unknown as D1Database & { tokens: RefreshRow[] };
}

const BASE_USER: UserRow = {
  id: 'u1',
  email: 'user@example.com',
  display_name: 'Tester',
  created_at: Date.now() - 100 * 24 * 60 * 60 * 1000,
};

function makeEnv(DB: D1Database): Env {
  return {
    DB,
    JWT_SECRET: 'test-secret-key-with-at-least-32-characters-long',
    ALLOWED_ORIGINS: 'https://app.journalink.example,https://localhost',
    COOKIE_SAME_SITE: 'Lax',
  };
}

describe('refresh token lifecycle', () => {
  it('caps sliding refresh expiry at family_expires_at (90-day absolute max) and cleans old rows', async () => {
    const now = Date.now();
    const raw = 'raw-valid-token-cap';
    const hash = await sha256Hex(raw);
    const familyExpiresAt = now + 5 * 24 * 60 * 60 * 1000; // only 5 days left of 90-day window

    const db = createMockDb(
      [
        {
          id: 'rt-active',
          user_id: BASE_USER.id,
          family_id: 'fam-1',
          token_hash: hash,
          device_id: 'android-1',
          expires_at: now + 3 * 24 * 60 * 60 * 1000,
          family_expires_at: familyExpiresAt,
          revoked_at: null,
          replaced_by_id: null,
          created_at: now - 85 * 24 * 60 * 60 * 1000,
        },
        {
          id: 'rt-stale',
          user_id: BASE_USER.id,
          family_id: 'fam-old',
          token_hash: 'stale-hash',
          device_id: 'web',
          expires_at: now - 10 * 24 * 60 * 60 * 1000, // expired 10 days ago (>7d)
          family_expires_at: now - 10 * 24 * 60 * 60 * 1000,
          revoked_at: now - 10 * 24 * 60 * 60 * 1000,
          replaced_by_id: null,
          created_at: now - 100 * 24 * 60 * 60 * 1000,
        },
      ],
      [BASE_USER],
    );

    const res = await app.request(
      '/v1/auth/refresh',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': 'android',
        },
        body: JSON.stringify({ refreshToken: raw }),
      },
      makeEnv(db),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { accessToken: string; refreshToken?: string };
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();

    // Wait one microtask tick for non-blocking cleanup
    await Promise.resolve();
    expect(db.tokens.find((t) => t.id === 'rt-stale')).toBeUndefined();

    const newRow = db.tokens.find((t) => t.id !== 'rt-active' && t.id !== 'rt-stale');
    expect(newRow).toBeDefined();
    expect(newRow?.expires_at).toBe(familyExpiresAt);
    expect(newRow?.family_expires_at).toBe(familyExpiresAt);
  });

  it('rejects refresh when absolute family_expires_at has passed', async () => {
    const now = Date.now();
    const raw = 'raw-abs-expired';
    const hash = await sha256Hex(raw);

    const db = createMockDb(
      [
        {
          id: 'rt-abs',
          user_id: BASE_USER.id,
          family_id: 'fam-abs',
          token_hash: hash,
          device_id: 'web',
          expires_at: now + 10 * 24 * 60 * 60 * 1000, // sliding still future
          family_expires_at: now - 1000, // absolute already expired
          revoked_at: null,
          replaced_by_id: null,
          created_at: now - 91 * 24 * 60 * 60 * 1000,
        },
      ],
      [BASE_USER],
    );

    const res = await app.request(
      '/v1/auth/refresh',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: raw }),
      },
      makeEnv(db),
    );

    expect(res.status).toBe(401);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe('SESSION_EXPIRED');
  });

  it('returns 409 within 20s rotation grace window without revoking the session family', async () => {
    const now = Date.now();
    const raw = 'raw-just-rotated';
    const hash = await sha256Hex(raw);

    const db = createMockDb(
      [
        {
          id: 'rt-old',
          user_id: BASE_USER.id,
          family_id: 'fam-race',
          token_hash: hash,
          device_id: 'web',
          expires_at: now + 20 * 24 * 60 * 60 * 1000,
          family_expires_at: now + 80 * 24 * 60 * 60 * 1000,
          revoked_at: now - 5_000, // rotated 5s ago (within 20s grace window)
          replaced_by_id: 'rt-new',
          created_at: now - 10 * 24 * 60 * 60 * 1000,
        },
        {
          id: 'rt-new',
          user_id: BASE_USER.id,
          family_id: 'fam-race',
          token_hash: 'new-hash',
          device_id: 'web',
          expires_at: now + 30 * 24 * 60 * 60 * 1000,
          family_expires_at: now + 80 * 24 * 60 * 60 * 1000,
          revoked_at: null,
          replaced_by_id: null,
          created_at: now - 5_000,
        },
      ],
      [BASE_USER],
    );

    const res = await app.request(
      '/v1/auth/refresh',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: raw }),
      },
      makeEnv(db),
    );

    expect(res.status).toBe(409);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe('TOKEN_ROTATION_IN_FLIGHT');
    // The new token in the family must remain active
    expect(db.tokens.find((t) => t.id === 'rt-new')?.revoked_at).toBeNull();
  });

  it('revokes entire session family on token reuse outside the 20s grace window', async () => {
    const now = Date.now();
    const raw = 'raw-stolen-old-token';
    const hash = await sha256Hex(raw);

    const db = createMockDb(
      [
        {
          id: 'rt-old',
          user_id: BASE_USER.id,
          family_id: 'fam-reuse',
          token_hash: hash,
          device_id: 'web',
          expires_at: now + 20 * 24 * 60 * 60 * 1000,
          family_expires_at: now + 80 * 24 * 60 * 60 * 1000,
          revoked_at: now - 60_000, // rotated 60s ago (outside 20s grace window)
          replaced_by_id: 'rt-new',
          created_at: now - 10 * 24 * 60 * 60 * 1000,
        },
        {
          id: 'rt-new',
          user_id: BASE_USER.id,
          family_id: 'fam-reuse',
          token_hash: 'new-hash-2',
          device_id: 'web',
          expires_at: now + 30 * 24 * 60 * 60 * 1000,
          family_expires_at: now + 80 * 24 * 60 * 60 * 1000,
          revoked_at: null,
          replaced_by_id: null,
          created_at: now - 60_000,
        },
      ],
      [BASE_USER],
    );

    const res = await app.request(
      '/v1/auth/refresh',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: raw }),
      },
      makeEnv(db),
    );

    expect(res.status).toBe(401);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe('TOKEN_REVOKED');
    // Entire family must be revoked
    expect(db.tokens.find((t) => t.id === 'rt-new')?.revoked_at).not.toBeNull();
  });
});

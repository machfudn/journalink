import { describe, expect, it } from 'vitest';
import { app } from '../src/index.js';
import {
  MUTATION_RETENTION_MS,
  runDailyCleanup,
  TOKEN_CLEANUP_RETENTION_MS,
  TOMBSTONE_RETENTION_MS,
} from '../src/lib/cleanup.js';
import { signAccessToken } from '../src/lib/jwt.js';
import type { Env } from '../src/env.js';

interface TombstoneRow {
  id: string;
  user_id: string;
  deleted_at: number | null;
  server_seq: number;
}

interface MutationRow {
  mutation_id: string;
  created_at: number;
}

interface TokenRow {
  id: string;
  expires_at: number;
  revoked_at: number | null;
}

interface CounterRow {
  user_id: string;
  last_seq: number;
  purged_up_to_seq: number;
}

interface RateLimitRow {
  key: string;
  count: number;
  reset_at: number;
}

function createCleanupMockDb(seed: {
  journals?: TombstoneRow[];
  reminders?: TombstoneRow[];
  mutations?: MutationRow[];
  tokens?: TokenRow[];
  counters?: CounterRow[];
  rateLimits?: RateLimitRow[];
}) {
  let journals = (seed.journals ?? []).map((r) => ({ ...r }));
  let reminders = (seed.reminders ?? []).map((r) => ({ ...r }));
  let mutations = (seed.mutations ?? []).map((r) => ({ ...r }));
  let tokens = (seed.tokens ?? []).map((r) => ({ ...r }));
  let rateLimits = (seed.rateLimits ?? []).map((r) => ({ ...r }));
  const counters = (seed.counters ?? []).map((r) => ({ ...r }));

  const makeStmt = (sql: string, args: unknown[] = []) => ({
    sql,
    args,
    bind(...params: unknown[]) {
      return makeStmt(sql, params);
    },
    async first<T>() {
      if (sql.includes('SELECT purged_up_to_seq FROM sync_counters WHERE user_id = ?')) {
        const userId = args[0] as string;
        const row = counters.find((c) => c.user_id === userId);
        return (row ? { purged_up_to_seq: row.purged_up_to_seq } : null) as T | null;
      }
      return null;
    },
    async all<T>() {
      if (sql.includes('FROM journal_entries') && sql.includes('MAX(server_seq)')) {
        const cutoff = args[0] as number;
        const grouped = new Map<string, number>();
        for (const r of journals) {
          if (r.deleted_at !== null && r.deleted_at < cutoff) {
            grouped.set(r.user_id, Math.max(grouped.get(r.user_id) ?? 0, r.server_seq));
          }
        }
        return {
          results: Array.from(grouped.entries()).map(([user_id, max_seq]) => ({
            user_id,
            max_seq,
          })) as T[],
        };
      }
      if (sql.includes('FROM reminders') && sql.includes('MAX(server_seq)')) {
        const cutoff = args[0] as number;
        const grouped = new Map<string, number>();
        for (const r of reminders) {
          if (r.deleted_at !== null && r.deleted_at < cutoff) {
            grouped.set(r.user_id, Math.max(grouped.get(r.user_id) ?? 0, r.server_seq));
          }
        }
        return {
          results: Array.from(grouped.entries()).map(([user_id, max_seq]) => ({
            user_id,
            max_seq,
          })) as T[],
        };
      }
      return { results: [] as T[] };
    },
    async run() {
      if (sql.includes('INSERT INTO sync_counters (user_id, last_seq, purged_up_to_seq)')) {
        const [user_id, last_seq, purged_up_to_seq] = args as [string, number, number];
        const existing = counters.find((c) => c.user_id === user_id);
        if (existing) {
          existing.purged_up_to_seq = Math.max(existing.purged_up_to_seq, purged_up_to_seq);
        } else {
          counters.push({ user_id, last_seq, purged_up_to_seq });
        }
        return { meta: { changes: 1 } };
      }
      if (sql.startsWith('DELETE FROM journal_entries WHERE deleted_at IS NOT NULL')) {
        const cutoff = args[0] as number;
        const before = journals.length;
        journals = journals.filter((r) => !(r.deleted_at !== null && r.deleted_at < cutoff));
        return { meta: { changes: before - journals.length } };
      }
      if (sql.startsWith('DELETE FROM reminders WHERE deleted_at IS NOT NULL')) {
        const cutoff = args[0] as number;
        const before = reminders.length;
        reminders = reminders.filter((r) => !(r.deleted_at !== null && r.deleted_at < cutoff));
        return { meta: { changes: before - reminders.length } };
      }
      if (sql.startsWith('DELETE FROM processed_mutations WHERE created_at < ?')) {
        const cutoff = args[0] as number;
        const before = mutations.length;
        mutations = mutations.filter((r) => !(r.created_at < cutoff));
        return { meta: { changes: before - mutations.length } };
      }
      if (sql.startsWith('DELETE FROM refresh_tokens WHERE expires_at < ?')) {
        const [expCutoff, revCutoff] = args as [number, number];
        const before = tokens.length;
        tokens = tokens.filter(
          (t) => !(t.expires_at < expCutoff || (t.revoked_at !== null && t.revoked_at < revCutoff)),
        );
        return { meta: { changes: before - tokens.length } };
      }
      if (sql.startsWith('DELETE FROM auth_rate_limits WHERE reset_at < ?')) {
        const cutoff = args[0] as number;
        const before = rateLimits.length;
        rateLimits = rateLimits.filter((r) => !(r.reset_at < cutoff));
        return { meta: { changes: before - rateLimits.length } };
      }
      return { meta: { changes: 0 } };
    },
  });

  return {
    get journals() {
      return journals;
    },
    get reminders() {
      return reminders;
    },
    get mutations() {
      return mutations;
    },
    get tokens() {
      return tokens;
    },
    get rateLimits() {
      return rateLimits;
    },
    counters,
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
  };
}

describe('runDailyCleanup', () => {
  it('advances purged_up_to_seq and deletes only expired tombstones, mutations, and tokens', async () => {
    const now = 1_800_000_000_000;
    const mock = createCleanupMockDb({
      journals: [
        { id: 'j_old', user_id: 'u1', deleted_at: now - TOMBSTONE_RETENTION_MS - 1000, server_seq: 12 },
        { id: 'j_recent', user_id: 'u1', deleted_at: now - TOMBSTONE_RETENTION_MS + 1000, server_seq: 15 },
        { id: 'j_active', user_id: 'u1', deleted_at: null, server_seq: 20 },
      ],
      reminders: [
        { id: 'r_old', user_id: 'u1', deleted_at: now - TOMBSTONE_RETENTION_MS - 5000, server_seq: 18 },
        { id: 'r_other', user_id: 'u2', deleted_at: now - TOMBSTONE_RETENTION_MS - 1000, server_seq: 7 },
      ],
      mutations: [
        { mutation_id: 'm_old', created_at: now - MUTATION_RETENTION_MS - 1 },
        { mutation_id: 'm_keep', created_at: now - MUTATION_RETENTION_MS + 5000 },
      ],
      tokens: [
        { id: 't_exp', expires_at: now - TOKEN_CLEANUP_RETENTION_MS - 100, revoked_at: null },
        { id: 't_rev', expires_at: now + 10000, revoked_at: now - TOKEN_CLEANUP_RETENTION_MS - 100 },
        { id: 't_keep', expires_at: now + 10000, revoked_at: null },
      ],
      counters: [{ user_id: 'u1', last_seq: 20, purged_up_to_seq: 5 }],
      rateLimits: [
        { key: 'login:old', count: 5, reset_at: now - 1000 },
        { key: 'login:active', count: 2, reset_at: now + 60_000 },
      ],
    });

    const stats = await runDailyCleanup(mock as unknown as D1Database, now);

    expect(stats).toEqual({
      purgedJournals: 1,
      purgedReminders: 2,
      purgedMutations: 1,
      purgedTokens: 2,
      purgedRateLimits: 1,
      updatedUsers: 2,
    });
    expect(mock.journals.map((j) => j.id)).toEqual(['j_recent', 'j_active']);
    expect(mock.reminders).toEqual([]);
    expect(mock.mutations.map((m) => m.mutation_id)).toEqual(['m_keep']);
    expect(mock.tokens.map((t) => t.id)).toEqual(['t_keep']);
    expect(mock.rateLimits.map((r) => r.key)).toEqual(['login:active']);
    expect(mock.counters.find((c) => c.user_id === 'u1')?.purged_up_to_seq).toBe(18);
    expect(mock.counters.find((c) => c.user_id === 'u2')?.purged_up_to_seq).toBe(7);
  });
});

describe('GET /v1/sync/pull stale cursor protection', () => {
  const jwtSecret = 'test-secret-key-at-least-32-chars-long';

  async function pullWithCursor(cursor: number, purgedUpToSeq: number) {
    const db = createCleanupMockDb({
      counters: [{ user_id: 'u1', last_seq: 50, purged_up_to_seq: purgedUpToSeq }],
    });
    const token = await signAccessToken('u1', 'u1@example.com', jwtSecret);
    const env: Env = {
      DB: db as unknown as D1Database,
      JWT_SECRET: jwtSecret,
      ALLOWED_ORIGINS: 'http://localhost:5173',
      COOKIE_SAME_SITE: 'Lax',
    };
    const res = await app.request(
      `/v1/sync/pull?cursor=${cursor}&limit=200`,
      { headers: { Authorization: `Bearer ${token}` } },
      env,
    );
    expect(res.status).toBe(200);
    return (await res.json()) as { resetRequired?: boolean; nextCursor: number; hasMore: boolean };
  }

  it('returns resetRequired when cursor > 0 and cursor < purged_up_to_seq', async () => {
    const body = await pullWithCursor(10, 25);
    expect(body.resetRequired).toBe(true);
    expect(body.nextCursor).toBe(0);
    expect(body.hasMore).toBe(false);
  });

  it('does NOT return resetRequired when cursor is 0 (initial/reset sync)', async () => {
    const body = await pullWithCursor(0, 25);
    expect(body.resetRequired).toBeUndefined();
  });

  it('does NOT return resetRequired when cursor >= purged_up_to_seq', async () => {
    const body = await pullWithCursor(25, 25);
    expect(body.resetRequired).toBeUndefined();
    expect(body.nextCursor).toBe(25);
  });
});

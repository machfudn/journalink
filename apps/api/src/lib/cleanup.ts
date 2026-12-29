export const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
export const MUTATION_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
export const TOKEN_CLEANUP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface CleanupStats {
  purgedJournals: number;
  purgedReminders: number;
  purgedMutations: number;
  purgedTokens: number;
  purgedRateLimits: number;
  updatedUsers: number;
}

/**
 * Daily D1 maintenance job:
 * 1. Advances sync_counters.purged_up_to_seq per user for expired tombstones so
 *    stale offline devices detect missed deletes and perform a safe resync.
 * 2. Hard-deletes expired journal & reminder tombstones (older than 90 days).
 * 3. Hard-deletes expired processed_mutations idempotency records (older than 90 days).
 * 4. Hard-deletes expired or revoked refresh_tokens (older than 7 days).
 * 5. Hard-deletes expired auth_rate_limits entries.
 */
export async function runDailyCleanup(db: D1Database, nowMs = Date.now()): Promise<CleanupStats> {
  const tombstoneCutoff = nowMs - TOMBSTONE_RETENTION_MS;
  const mutationCutoff = nowMs - MUTATION_RETENTION_MS;
  const tokenCutoff = nowMs - TOKEN_CLEANUP_RETENTION_MS;

  // 1. Find MAX(server_seq) of expired tombstones per user across both tables
  const [jMaxRes, rMaxRes] = await Promise.all([
    db
      .prepare(
        `SELECT user_id, MAX(server_seq) AS max_seq
         FROM journal_entries
         WHERE deleted_at IS NOT NULL AND deleted_at < ?
         GROUP BY user_id`,
      )
      .bind(tombstoneCutoff)
      .all<{ user_id: string; max_seq: number }>(),
    db
      .prepare(
        `SELECT user_id, MAX(server_seq) AS max_seq
         FROM reminders
         WHERE deleted_at IS NOT NULL AND deleted_at < ?
         GROUP BY user_id`,
      )
      .bind(tombstoneCutoff)
      .all<{ user_id: string; max_seq: number }>(),
  ]);

  const userMaxSeq = new Map<string, number>();
  for (const row of jMaxRes.results ?? []) {
    userMaxSeq.set(row.user_id, Math.max(userMaxSeq.get(row.user_id) ?? 0, row.max_seq));
  }
  for (const row of rMaxRes.results ?? []) {
    userMaxSeq.set(row.user_id, Math.max(userMaxSeq.get(row.user_id) ?? 0, row.max_seq));
  }

  // Advance purged_up_to_seq monotonically BEFORE deleting tombstones
  // so a partial failure can safely be retried on the next cron run.
  if (userMaxSeq.size > 0) {
    const seqStatements: D1PreparedStatement[] = [];
    for (const [userId, maxSeq] of userMaxSeq.entries()) {
      seqStatements.push(
        db
          .prepare(
            `INSERT INTO sync_counters (user_id, last_seq, purged_up_to_seq)
             VALUES (?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET
               purged_up_to_seq = MAX(sync_counters.purged_up_to_seq, excluded.purged_up_to_seq)`,
          )
          .bind(userId, maxSeq, maxSeq),
      );
    }
    await db.batch(seqStatements);
  }

  // 2-5. Hard-delete expired tombstones, processed_mutations, refresh_tokens, and auth_rate_limits
  const [jDelRes, rDelRes, mDelRes, tDelRes, rlDelRes] = await Promise.all([
    db
      .prepare('DELETE FROM journal_entries WHERE deleted_at IS NOT NULL AND deleted_at < ?')
      .bind(tombstoneCutoff)
      .run(),
    db
      .prepare('DELETE FROM reminders WHERE deleted_at IS NOT NULL AND deleted_at < ?')
      .bind(tombstoneCutoff)
      .run(),
    db
      .prepare('DELETE FROM processed_mutations WHERE created_at < ?')
      .bind(mutationCutoff)
      .run(),
    db
      .prepare(
        'DELETE FROM refresh_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)',
      )
      .bind(tokenCutoff, tokenCutoff)
      .run(),
    db
      .prepare('DELETE FROM auth_rate_limits WHERE reset_at < ?')
      .bind(nowMs)
      .run(),
  ]);

  return {
    purgedJournals: jDelRes.meta?.changes ?? 0,
    purgedReminders: rDelRes.meta?.changes ?? 0,
    purgedMutations: mDelRes.meta?.changes ?? 0,
    purgedTokens: tDelRes.meta?.changes ?? 0,
    purgedRateLimits: rlDelRes.meta?.changes ?? 0,
    updatedUsers: userMaxSeq.size,
  };
}

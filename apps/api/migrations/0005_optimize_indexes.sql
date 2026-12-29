-- Drop duplicate index created in 0003 (0002 already created idx_refresh_tokens_expires)
DROP INDEX IF EXISTS idx_refresh_tokens_expires_at;

-- Partial index for revoked token cleanup branch
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_revoked_at
  ON refresh_tokens(revoked_at)
  WHERE revoked_at IS NOT NULL;

-- Replace deleted_at-only partial indexes with covering indexes for daily purge MAX(server_seq) GROUP BY user_id
DROP INDEX IF EXISTS idx_journal_deleted_at;
CREATE INDEX IF NOT EXISTS idx_journal_deleted_cleanup
  ON journal_entries(deleted_at, user_id, server_seq)
  WHERE deleted_at IS NOT NULL;

DROP INDEX IF EXISTS idx_reminders_deleted_at;
CREATE INDEX IF NOT EXISTS idx_reminders_deleted_cleanup
  ON reminders(deleted_at, user_id, server_seq)
  WHERE deleted_at IS NOT NULL;

-- Index for purging expired rate limit entries
CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_reset_at
  ON auth_rate_limits(reset_at);

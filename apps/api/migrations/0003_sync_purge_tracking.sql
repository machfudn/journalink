-- Track highest server_seq purged per user so stale offline devices can detect missed tombstones
ALTER TABLE sync_counters ADD COLUMN purged_up_to_seq INTEGER NOT NULL DEFAULT 0;

-- Partial indexes so daily purge scans only tombstones, not active user records
CREATE INDEX IF NOT EXISTS idx_journal_deleted_at
  ON journal_entries(deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reminders_deleted_at
  ON reminders(deleted_at)
  WHERE deleted_at IS NOT NULL;

-- Global created_at index for processed_mutations TTL purge
CREATE INDEX IF NOT EXISTS idx_processed_mutations_created_at
  ON processed_mutations(created_at);

-- Index for refresh_tokens expiry/revocation cleanup
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at
  ON refresh_tokens(expires_at);

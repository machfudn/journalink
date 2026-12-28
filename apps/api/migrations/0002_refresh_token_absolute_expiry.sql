-- Add absolute session family expiration (90 days) and index for opportunistic cleanup
ALTER TABLE refresh_tokens ADD COLUMN family_expires_at INTEGER;

-- Backfill existing sessions: 90 days (7,776,000,000 ms) from created_at
UPDATE refresh_tokens
SET family_expires_at = created_at + 7776000000
WHERE family_expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires
ON refresh_tokens(expires_at);

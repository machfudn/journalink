-- Deduplicate any existing active journal_entries sharing (user_id, local_date).
-- Keeps the winner with highest (updated_hlc, server_seq, id) and soft-deletes/scrubs older duplicates.
UPDATE journal_entries
SET
  title = '',
  body = '',
  mood = NULL,
  tags_json = '[]',
  deleted_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  deleted_hlc = CASE WHEN deleted_hlc = '' THEN updated_hlc ELSE deleted_hlc END
WHERE deleted_at IS NULL
  AND id NOT IN (
    SELECT winner_id FROM (
      SELECT
        id AS winner_id,
        ROW_NUMBER() OVER (
          PARTITION BY user_id, local_date
          ORDER BY updated_hlc DESC, server_seq DESC, id DESC
        ) AS rn
      FROM journal_entries
      WHERE deleted_at IS NULL
    )
    WHERE rn = 1
  );

-- Enforce at most one active journal per user per local_date
CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_user_date_active_unique
  ON journal_entries(user_id, local_date)
  WHERE deleted_at IS NULL;

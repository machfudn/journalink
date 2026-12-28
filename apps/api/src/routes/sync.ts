import { Hono } from 'hono';
import {
  mergeJournalEntry,
  mergeReminder,
  resolveConflictSchema,
  syncPullQuerySchema,
  syncPushRequestSchema,
} from '@journalink/shared';
import type { ConflictSnapshot, JournalEntry, Mood, Reminder } from '@journalink/shared';
import type { AppEnv } from '../env.js';
import { requireAuth } from '../middleware/auth.js';

export const syncRoutes = new Hono<AppEnv>();

syncRoutes.use('*', requireAuth);

interface JournalRow {
  id: string;
  user_id: string;
  local_date: string;
  title: string;
  title_hlc: string;
  body: string;
  body_hlc: string;
  mood: string | null;
  mood_hlc: string;
  tags_json: string;
  tags_hlc: string;
  deleted_at: number | null;
  deleted_hlc: string;
  updated_hlc: string;
  server_seq: number;
  created_at: number;
}

interface ReminderRow {
  id: string;
  user_id: string;
  local_date: string;
  local_date_hlc: string;
  due_time: string;
  due_time_hlc: string;
  title: string;
  title_hlc: string;
  notes: string;
  notes_hlc: string;
  completed_at: number | null;
  completed_hlc: string;
  deleted_at: number | null;
  deleted_hlc: string;
  updated_hlc: string;
  server_seq: number;
  created_at: number;
}

interface ConflictRow {
  id: string;
  user_id: string;
  entity_type: 'journal';
  entity_id: string;
  local_date: string;
  losing_title: string;
  losing_body: string;
  losing_hlc: string;
  winning_hlc: string;
  resolved_at: number | null;
  server_seq: number;
  created_at: number;
}

function rowToJournal(row: JournalRow): JournalEntry {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags_json);
    if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === 'string');
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    localDate: row.local_date,
    title: row.title,
    titleHlc: row.title_hlc,
    body: row.body,
    bodyHlc: row.body_hlc,
    mood: (row.mood as Mood | null) ?? null,
    moodHlc: row.mood_hlc,
    tags,
    tagsHlc: row.tags_hlc,
    deletedAt: row.deleted_at,
    deletedHlc: row.deleted_hlc,
    updatedHlc: row.updated_hlc,
    serverSeq: row.server_seq,
    createdAt: row.created_at,
  };
}

function rowToReminder(row: ReminderRow): Reminder {
  return {
    id: row.id,
    userId: row.user_id,
    localDate: row.local_date,
    localDateHlc: row.local_date_hlc,
    dueTime: row.due_time,
    dueTimeHlc: row.due_time_hlc,
    title: row.title,
    titleHlc: row.title_hlc,
    notes: row.notes,
    notesHlc: row.notes_hlc,
    completedAt: row.completed_at,
    completedHlc: row.completed_hlc,
    deletedAt: row.deleted_at,
    deletedHlc: row.deleted_hlc,
    updatedHlc: row.updated_hlc,
    serverSeq: row.server_seq,
    createdAt: row.created_at,
  };
}

function rowToConflict(row: ConflictRow): ConflictSnapshot {
  return {
    id: row.id,
    userId: row.user_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    localDate: row.local_date,
    losingTitle: row.losing_title,
    losingBody: row.losing_body,
    losingHlc: row.losing_hlc,
    winningHlc: row.winning_hlc,
    resolvedAt: row.resolved_at,
    serverSeq: row.server_seq,
    createdAt: row.created_at,
  };
}

async function bumpServerSeq(db: D1Database, userId: string): Promise<number> {
  await db
    .prepare('INSERT INTO sync_counters (user_id, last_seq) VALUES (?, 0) ON CONFLICT(user_id) DO NOTHING')
    .bind(userId)
    .run();
  const updated = await db
    .prepare('UPDATE sync_counters SET last_seq = last_seq + 1 WHERE user_id = ? RETURNING last_seq')
    .bind(userId)
    .first<{ last_seq: number }>();
  return updated?.last_seq ?? 1;
}

syncRoutes.post('/push', async (c) => {
  const { userId } = c.get('auth');
  const rawBody = await c.req.json().catch(() => null);
  const parsed = syncPushRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Payload sync tidak valid', details: parsed.error.flatten() }, 400);
  }

  const db = c.env.DB;
  const ackedIds: string[] = [];
  const conflicts: ConflictSnapshot[] = [];
  let latestSeq = 0;
  const nowMs = Date.now();

  for (const mutation of parsed.data.mutations) {
    // Idempotency check
    const seen = await db
      .prepare('SELECT mutation_id FROM processed_mutations WHERE mutation_id = ? AND user_id = ?')
      .bind(mutation.mutationId, userId)
      .first();

    if (seen) {
      ackedIds.push(mutation.mutationId);
      continue;
    }

    if (mutation.entityType === 'journal') {
      const existingRow = await db
        .prepare('SELECT * FROM journal_entries WHERE id = ? AND user_id = ?')
        .bind(mutation.payload.id, userId)
        .first<JournalRow>();

      const existing = existingRow ? rowToJournal(existingRow) : null;
      const result = mergeJournalEntry(existing, mutation.payload, userId, nowMs);

      if (result.changed) {
        const seq = await bumpServerSeq(db, userId);
        latestSeq = Math.max(latestSeq, seq);
        const m = result.merged;
        await db
          .prepare(
            `INSERT INTO journal_entries (
               id, user_id, local_date, title, title_hlc, body, body_hlc,
               mood, mood_hlc, tags_json, tags_hlc, deleted_at, deleted_hlc,
               updated_hlc, server_seq, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               local_date = excluded.local_date,
               title = excluded.title,
               title_hlc = excluded.title_hlc,
               body = excluded.body,
               body_hlc = excluded.body_hlc,
               mood = excluded.mood,
               mood_hlc = excluded.mood_hlc,
               tags_json = excluded.tags_json,
               tags_hlc = excluded.tags_hlc,
               deleted_at = excluded.deleted_at,
               deleted_hlc = excluded.deleted_hlc,
               updated_hlc = excluded.updated_hlc,
               server_seq = excluded.server_seq
             WHERE journal_entries.user_id = excluded.user_id`,
          )
          .bind(
            m.id,
            userId,
            m.localDate,
            m.title,
            m.titleHlc,
            m.body,
            m.bodyHlc,
            m.mood,
            m.moodHlc,
            JSON.stringify(m.tags),
            m.tagsHlc,
            m.deletedAt,
            m.deletedHlc,
            m.updatedHlc,
            seq,
            m.createdAt,
          )
          .run();
      }

      if (result.conflictSnapshot) {
        const cfSeq = await bumpServerSeq(db, userId);
        latestSeq = Math.max(latestSeq, cfSeq);
        const cf = result.conflictSnapshot;
        await db
          .prepare(
            `INSERT OR IGNORE INTO conflict_snapshots (
               id, user_id, entity_type, entity_id, local_date,
               losing_title, losing_body, losing_hlc, winning_hlc,
               resolved_at, server_seq, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            cf.id,
            userId,
            cf.entityType,
            cf.entityId,
            cf.localDate,
            cf.losingTitle,
            cf.losingBody,
            cf.losingHlc,
            cf.winningHlc,
            null,
            cfSeq,
            cf.createdAt,
          )
          .run();
        conflicts.push({ ...cf, serverSeq: cfSeq });
      }
    } else if (mutation.entityType === 'reminder') {
      const existingRow = await db
        .prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
        .bind(mutation.payload.id, userId)
        .first<ReminderRow>();

      const existing = existingRow ? rowToReminder(existingRow) : null;
      const result = mergeReminder(existing, mutation.payload, userId, nowMs);

      if (result.changed) {
        const seq = await bumpServerSeq(db, userId);
        latestSeq = Math.max(latestSeq, seq);
        const m = result.merged;
        await db
          .prepare(
            `INSERT INTO reminders (
               id, user_id, local_date, local_date_hlc, due_time, due_time_hlc,
               title, title_hlc, notes, notes_hlc, completed_at, completed_hlc,
               deleted_at, deleted_hlc, updated_hlc, server_seq, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               local_date = excluded.local_date,
               local_date_hlc = excluded.local_date_hlc,
               due_time = excluded.due_time,
               due_time_hlc = excluded.due_time_hlc,
               title = excluded.title,
               title_hlc = excluded.title_hlc,
               notes = excluded.notes,
               notes_hlc = excluded.notes_hlc,
               completed_at = excluded.completed_at,
               completed_hlc = excluded.completed_hlc,
               deleted_at = excluded.deleted_at,
               deleted_hlc = excluded.deleted_hlc,
               updated_hlc = excluded.updated_hlc,
               server_seq = excluded.server_seq
             WHERE reminders.user_id = excluded.user_id`,
          )
          .bind(
            m.id,
            userId,
            m.localDate,
            m.localDateHlc,
            m.dueTime,
            m.dueTimeHlc,
            m.title,
            m.titleHlc,
            m.notes,
            m.notesHlc,
            m.completedAt,
            m.completedHlc,
            m.deletedAt,
            m.deletedHlc,
            m.updatedHlc,
            seq,
            m.createdAt,
          )
          .run();
      }
    }

    await db
      .prepare('INSERT OR IGNORE INTO processed_mutations (mutation_id, user_id, created_at) VALUES (?, ?, ?)')
      .bind(mutation.mutationId, userId, nowMs)
      .run();
    ackedIds.push(mutation.mutationId);
  }

  if (latestSeq === 0) {
    const counter = await db
      .prepare('SELECT last_seq FROM sync_counters WHERE user_id = ?')
      .bind(userId)
      .first<{ last_seq: number }>();
    latestSeq = counter?.last_seq ?? 0;
  }

  return c.json({ ackedIds, conflicts, serverSeq: latestSeq });
});

syncRoutes.get('/pull', async (c) => {
  const { userId } = c.get('auth');
  const parsed = syncPullQuerySchema.safeParse({
    cursor: c.req.query('cursor'),
    limit: c.req.query('limit'),
  });
  if (!parsed.success) {
    return c.json({ error: 'Parameter pull tidak valid' }, 400);
  }

  const { cursor, limit } = parsed.data;
  const db = c.env.DB;

  const [journalsRes, remindersRes, conflictsRes] = await Promise.all([
    db
      .prepare('SELECT * FROM journal_entries WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?')
      .bind(userId, cursor, limit)
      .all<JournalRow>(),
    db
      .prepare('SELECT * FROM reminders WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?')
      .bind(userId, cursor, limit)
      .all<ReminderRow>(),
    db
      .prepare('SELECT * FROM conflict_snapshots WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?')
      .bind(userId, cursor, limit)
      .all<ConflictRow>(),
  ]);

  const journalEntries = (journalsRes.results ?? []).map(rowToJournal);
  const reminders = (remindersRes.results ?? []).map(rowToReminder);
  const conflictSnapshots = (conflictsRes.results ?? []).map(rowToConflict);

  let nextCursor = cursor;
  for (const j of journalEntries) nextCursor = Math.max(nextCursor, j.serverSeq);
  for (const r of reminders) nextCursor = Math.max(nextCursor, r.serverSeq);
  for (const cf of conflictSnapshots) nextCursor = Math.max(nextCursor, cf.serverSeq);

  const hasMore =
    journalEntries.length === limit || reminders.length === limit || conflictSnapshots.length === limit;

  return c.json({
    journalEntries,
    reminders,
    conflictSnapshots,
    nextCursor,
    hasMore,
  });
});

syncRoutes.post('/conflicts/resolve', async (c) => {
  const { userId } = c.get('auth');
  const rawBody = await c.req.json().catch(() => null);
  const parsed = resolveConflictSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'snapshotId tidak valid' }, 400);
  }

  const seq = await bumpServerSeq(c.env.DB, userId);
  const nowMs = Date.now();
  await c.env.DB.prepare(
    'UPDATE conflict_snapshots SET resolved_at = ?, server_seq = ? WHERE id = ? AND user_id = ?',
  )
    .bind(nowMs, seq, parsed.data.snapshotId, userId)
    .run();

  return c.json({ ok: true, serverSeq: seq });
});

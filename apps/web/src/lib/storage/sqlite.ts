import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { ConflictSnapshot, JournalEntry, Mood, OutboxMutation, Reminder } from '@journalink/shared';
import type { StorageAdapter } from './adapter.js';

const DB_NAME = 'journalink_mobile';
const SCHEMA_VERSION = 2;

const JOURNAL_COLUMNS =
  'id, user_id, local_date, title, title_hlc, body, body_hlc, mood, mood_hlc, tags_json, tags_hlc, deleted_at, deleted_hlc, updated_hlc, server_seq, created_at';
const REMINDER_COLUMNS =
  'id, user_id, local_date, local_date_hlc, due_time, due_time_hlc, title, title_hlc, notes, notes_hlc, completed_at, completed_hlc, deleted_at, deleted_hlc, updated_hlc, server_seq, created_at';
const CONFLICT_COLUMNS =
  'id, user_id, entity_type, entity_id, local_date, losing_title, losing_body, losing_hlc, winning_hlc, resolved_at, server_seq, created_at';

export class SqliteStorage implements StorageAdapter {
  private sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: SQLiteDBConnection | null = null;

  async init(): Promise<void> {
    if (this.db) return;
    this.db = await this.sqlite.createConnection(DB_NAME, false, 'no-encryption', SCHEMA_VERSION, false);
    await this.db.open();

    const verRes = await this.db.query('PRAGMA user_version');
    const currentVersion = Number(verRes.values?.[0]?.user_version ?? 0);
    if (currentVersion >= SCHEMA_VERSION) return;

    if (currentVersion < 1) {
      await this.db.execute(`
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS journals (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          local_date TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          title_hlc TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          body_hlc TEXT NOT NULL DEFAULT '',
          mood TEXT,
          mood_hlc TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          tags_hlc TEXT NOT NULL DEFAULT '',
          deleted_at INTEGER,
          deleted_hlc TEXT NOT NULL DEFAULT '',
          updated_hlc TEXT NOT NULL,
          server_seq INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_j_date ON journals(local_date);

        CREATE TABLE IF NOT EXISTS reminders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          local_date TEXT NOT NULL,
          local_date_hlc TEXT NOT NULL DEFAULT '',
          due_time TEXT NOT NULL,
          due_time_hlc TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL,
          title_hlc TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          notes_hlc TEXT NOT NULL DEFAULT '',
          completed_at INTEGER,
          completed_hlc TEXT NOT NULL DEFAULT '',
          deleted_at INTEGER,
          deleted_hlc TEXT NOT NULL DEFAULT '',
          updated_hlc TEXT NOT NULL,
          server_seq INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_r_date ON reminders(local_date);
        CREATE INDEX IF NOT EXISTS idx_r_upcoming ON reminders(local_date, due_time) WHERE deleted_at IS NULL AND completed_at IS NULL;

        CREATE TABLE IF NOT EXISTS conflicts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          local_date TEXT NOT NULL,
          losing_title TEXT NOT NULL,
          losing_body TEXT NOT NULL,
          losing_hlc TEXT NOT NULL,
          winning_hlc TEXT NOT NULL,
          resolved_at INTEGER,
          server_seq INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_c_unresolved ON conflicts(created_at DESC) WHERE resolved_at IS NULL;

        CREATE TABLE IF NOT EXISTS outbox (
          mutation_id TEXT PRIMARY KEY,
          entity_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_outbox_created ON outbox(created_at ASC);
      `);
    }

    if (currentVersion < 2) {
      await this.db.execute(`
        DROP INDEX IF EXISTS idx_j_active_date;
        CREATE INDEX IF NOT EXISTS idx_j_active_date_order
          ON journals(local_date, updated_hlc DESC, server_seq DESC, id DESC)
          WHERE deleted_at IS NULL;

        DROP INDEX IF EXISTS idx_r_active_date;
        CREATE INDEX IF NOT EXISTS idx_r_active_date_time
          ON reminders(local_date, due_time ASC)
          WHERE deleted_at IS NULL;

        PRAGMA user_version = ${SCHEMA_VERSION};
      `);
    }
  }

  private getDb(): SQLiteDBConnection {
    if (!this.db) throw new Error('SQLite belum diinisialisasi');
    return this.db;
  }

  private mapJournal(r: Record<string, unknown>): JournalEntry {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(String(r.tags_json ?? '[]'));
      if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === 'string');
    } catch {
      tags = [];
    }
    return {
      id: String(r.id),
      userId: String(r.user_id),
      localDate: String(r.local_date),
      title: String(r.title ?? ''),
      titleHlc: String(r.title_hlc ?? ''),
      body: String(r.body ?? ''),
      bodyHlc: String(r.body_hlc ?? ''),
      mood: (r.mood ? String(r.mood) : null) as Mood | null,
      moodHlc: String(r.mood_hlc ?? ''),
      tags,
      tagsHlc: String(r.tags_hlc ?? ''),
      deletedAt: r.deleted_at == null ? null : Number(r.deleted_at),
      deletedHlc: String(r.deleted_hlc ?? ''),
      updatedHlc: String(r.updated_hlc ?? ''),
      serverSeq: Number(r.server_seq ?? 0),
      createdAt: Number(r.created_at ?? 0),
    };
  }

  private mapReminder(r: Record<string, unknown>): Reminder {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      localDate: String(r.local_date),
      localDateHlc: String(r.local_date_hlc ?? ''),
      dueTime: String(r.due_time),
      dueTimeHlc: String(r.due_time_hlc ?? ''),
      title: String(r.title),
      titleHlc: String(r.title_hlc ?? ''),
      notes: String(r.notes ?? ''),
      notesHlc: String(r.notes_hlc ?? ''),
      completedAt: r.completed_at == null ? null : Number(r.completed_at),
      completedHlc: String(r.completed_hlc ?? ''),
      deletedAt: r.deleted_at == null ? null : Number(r.deleted_at),
      deletedHlc: String(r.deleted_hlc ?? ''),
      updatedHlc: String(r.updated_hlc ?? ''),
      serverSeq: Number(r.server_seq ?? 0),
      createdAt: Number(r.created_at ?? 0),
    };
  }

  async getMeta(key: string): Promise<string | null> {
    const res = await this.getDb().query('SELECT value FROM meta WHERE key = ?', [key]);
    return res.values?.[0]?.value != null ? String(res.values[0].value) : null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.getDb().run(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  async getJournalByDate(localDate: string): Promise<JournalEntry | null> {
    const res = await this.getDb().query(
      `SELECT ${JOURNAL_COLUMNS} FROM journals WHERE local_date = ? AND deleted_at IS NULL ORDER BY updated_hlc DESC, server_seq DESC, id DESC LIMIT 1`,
      [localDate],
    );
    const row = res.values?.[0];
    return row ? this.mapJournal(row) : null;
  }

  async getJournalsByIds(ids: string[]): Promise<JournalEntry[]> {
    if (ids.length === 0) return [];
    const results: JournalEntry[] = [];
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const placeholders = chunk.map(() => '?').join(',');
      const res = await this.getDb().query(
        `SELECT ${JOURNAL_COLUMNS} FROM journals WHERE id IN (${placeholders})`,
        chunk,
      );
      for (const r of res.values ?? []) results.push(this.mapJournal(r));
    }
    return results;
  }

  async getJournalsInRange(startDate: string, endDate: string): Promise<JournalEntry[]> {
    const res = await this.getDb().query(
      `SELECT ${JOURNAL_COLUMNS} FROM journals WHERE local_date >= ? AND local_date <= ? AND deleted_at IS NULL`,
      [startDate, endDate],
    );
    return (res.values ?? []).map((r) => this.mapJournal(r));
  }

  async getJournalDatesInRange(startDate: string, endDate: string): Promise<string[]> {
    const res = await this.getDb().query(
      'SELECT DISTINCT local_date FROM journals WHERE local_date >= ? AND local_date <= ? AND deleted_at IS NULL',
      [startDate, endDate],
    );
    return (res.values ?? []).map((r) => String(r.local_date));
  }

  async getAllActiveJournals(): Promise<JournalEntry[]> {
    const res = await this.getDb().query(`SELECT ${JOURNAL_COLUMNS} FROM journals WHERE deleted_at IS NULL`);
    return (res.values ?? []).map((r) => this.mapJournal(r));
  }

  async upsertJournal(e: JournalEntry): Promise<void> {
    await this.upsertJournalsBatch([e]);
  }

  async upsertJournalsBatch(entries: JournalEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const sql = `INSERT INTO journals (
        id, user_id, local_date, title, title_hlc, body, body_hlc,
        mood, mood_hlc, tags_json, tags_hlc, deleted_at, deleted_hlc,
        updated_hlc, server_seq, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        local_date = excluded.local_date, title = excluded.title, title_hlc = excluded.title_hlc,
        body = excluded.body, body_hlc = excluded.body_hlc, mood = excluded.mood,
        mood_hlc = excluded.mood_hlc, tags_json = excluded.tags_json, tags_hlc = excluded.tags_hlc,
        deleted_at = excluded.deleted_at, deleted_hlc = excluded.deleted_hlc,
        updated_hlc = excluded.updated_hlc, server_seq = excluded.server_seq`;
    const statements = entries.map((e) => ({
      statement: sql,
      values: [
        e.id, e.userId, e.localDate, e.title, e.titleHlc, e.body, e.bodyHlc,
        e.mood, e.moodHlc, JSON.stringify(e.tags), e.tagsHlc, e.deletedAt, e.deletedHlc,
        e.updatedHlc, e.serverSeq, e.createdAt,
      ],
    }));
    await this.getDb().executeSet(statements, true);
  }

  async getRemindersByDate(localDate: string): Promise<Reminder[]> {
    const res = await this.getDb().query(
      `SELECT ${REMINDER_COLUMNS} FROM reminders WHERE local_date = ? AND deleted_at IS NULL ORDER BY due_time ASC`,
      [localDate],
    );
    return (res.values ?? []).map((r) => this.mapReminder(r));
  }

  async getRemindersByIds(ids: string[]): Promise<Reminder[]> {
    if (ids.length === 0) return [];
    const results: Reminder[] = [];
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const placeholders = chunk.map(() => '?').join(',');
      const res = await this.getDb().query(
        `SELECT ${REMINDER_COLUMNS} FROM reminders WHERE id IN (${placeholders})`,
        chunk,
      );
      for (const r of res.values ?? []) results.push(this.mapReminder(r));
    }
    return results;
  }

  async getRemindersInRange(startDate: string, endDate: string): Promise<Reminder[]> {
    const res = await this.getDb().query(
      `SELECT ${REMINDER_COLUMNS} FROM reminders WHERE local_date >= ? AND local_date <= ? AND deleted_at IS NULL`,
      [startDate, endDate],
    );
    return (res.values ?? []).map((r) => this.mapReminder(r));
  }

  async getReminderCountsInRange(startDate: string, endDate: string): Promise<Record<string, number>> {
    const res = await this.getDb().query(
      'SELECT local_date, COUNT(*) as cnt FROM reminders WHERE local_date >= ? AND local_date <= ? AND deleted_at IS NULL GROUP BY local_date',
      [startDate, endDate],
    );
    const counts: Record<string, number> = {};
    for (const r of res.values ?? []) {
      counts[String(r.local_date)] = Number(r.cnt ?? 0);
    }
    return counts;
  }

  async getAllActiveReminders(): Promise<Reminder[]> {
    const res = await this.getDb().query(
      `SELECT ${REMINDER_COLUMNS} FROM reminders WHERE deleted_at IS NULL ORDER BY local_date DESC, due_time ASC`,
    );
    return (res.values ?? []).map((r) => this.mapReminder(r));
  }

  async getUpcomingActiveReminders(): Promise<Reminder[]> {
    const res = await this.getDb().query(
      `SELECT id, user_id, local_date, due_time, title, notes, completed_at, deleted_at, updated_hlc, server_seq, created_at FROM reminders WHERE deleted_at IS NULL AND completed_at IS NULL ORDER BY local_date ASC, due_time ASC`,
    );
    return (res.values ?? []).map((r) => this.mapReminder(r));
  }

  async getLocalDataCounts(): Promise<{ journalCount: number; reminderCount: number; pendingCount: number }> {
    const db = this.getDb();
    const [jRes, rRes, oRes] = await Promise.all([
      db.query('SELECT COUNT(*) as cnt FROM journals WHERE deleted_at IS NULL'),
      db.query('SELECT COUNT(*) as cnt FROM reminders WHERE deleted_at IS NULL'),
      db.query('SELECT COUNT(*) as cnt FROM outbox'),
    ]);
    return {
      journalCount: Number(jRes.values?.[0]?.cnt ?? 0),
      reminderCount: Number(rRes.values?.[0]?.cnt ?? 0),
      pendingCount: Number(oRes.values?.[0]?.cnt ?? 0),
    };
  }

  async upsertReminder(r: Reminder): Promise<void> {
    await this.upsertRemindersBatch([r]);
  }

  async upsertRemindersBatch(reminders: Reminder[]): Promise<void> {
    if (reminders.length === 0) return;
    const sql = `INSERT INTO reminders (
        id, user_id, local_date, local_date_hlc, due_time, due_time_hlc,
        title, title_hlc, notes, notes_hlc, completed_at, completed_hlc,
        deleted_at, deleted_hlc, updated_hlc, server_seq, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        local_date = excluded.local_date, local_date_hlc = excluded.local_date_hlc,
        due_time = excluded.due_time, due_time_hlc = excluded.due_time_hlc,
        title = excluded.title, title_hlc = excluded.title_hlc,
        notes = excluded.notes, notes_hlc = excluded.notes_hlc,
        completed_at = excluded.completed_at, completed_hlc = excluded.completed_hlc,
        deleted_at = excluded.deleted_at, deleted_hlc = excluded.deleted_hlc,
        updated_hlc = excluded.updated_hlc, server_seq = excluded.server_seq`;
    const statements = reminders.map((r) => ({
      statement: sql,
      values: [
        r.id, r.userId, r.localDate, r.localDateHlc, r.dueTime, r.dueTimeHlc,
        r.title, r.titleHlc, r.notes, r.notesHlc, r.completedAt, r.completedHlc,
        r.deletedAt, r.deletedHlc, r.updatedHlc, r.serverSeq, r.createdAt,
      ],
    }));
    await this.getDb().executeSet(statements, true);
  }

  async getUnresolvedConflicts(): Promise<ConflictSnapshot[]> {
    const res = await this.getDb().query(
      `SELECT ${CONFLICT_COLUMNS} FROM conflicts WHERE resolved_at IS NULL ORDER BY created_at DESC`,
    );
    return (res.values ?? []).map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      entityType: 'journal' as const,
      entityId: String(r.entity_id),
      localDate: String(r.local_date),
      losingTitle: String(r.losing_title ?? ''),
      losingBody: String(r.losing_body ?? ''),
      losingHlc: String(r.losing_hlc),
      winningHlc: String(r.winning_hlc),
      resolvedAt: r.resolved_at == null ? null : Number(r.resolved_at),
      serverSeq: Number(r.server_seq ?? 0),
      createdAt: Number(r.created_at ?? 0),
    }));
  }

  async upsertConflict(c: ConflictSnapshot): Promise<void> {
    await this.getDb().run(
      `INSERT INTO conflicts (
        id, user_id, entity_type, entity_id, local_date,
        losing_title, losing_body, losing_hlc, winning_hlc,
        resolved_at, server_seq, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        resolved_at = excluded.resolved_at, server_seq = excluded.server_seq`,
      [
        c.id, c.userId, c.entityType, c.entityId, c.localDate,
        c.losingTitle, c.losingBody, c.losingHlc, c.winningHlc,
        c.resolvedAt, c.serverSeq, c.createdAt,
      ],
    );
  }

  async markConflictResolved(id: string, resolvedAt: number): Promise<void> {
    await this.getDb().run('UPDATE conflicts SET resolved_at = ? WHERE id = ?', [resolvedAt, id]);
  }

  async enqueueOutbox(mutation: OutboxMutation): Promise<void> {
    await this.getDb().run(
      `INSERT INTO outbox (mutation_id, entity_type, payload_json, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(mutation_id) DO UPDATE SET payload_json = excluded.payload_json`,
      [mutation.mutationId, mutation.entityType, JSON.stringify(mutation.payload), mutation.createdAt],
    );
  }

  async getOutbox(limit = 50): Promise<OutboxMutation[]> {
    const res = await this.getDb().query(
      'SELECT mutation_id, entity_type, payload_json, created_at FROM outbox ORDER BY created_at ASC LIMIT ?',
      [limit],
    );
    return (res.values ?? []).map((r) => ({
      mutationId: String(r.mutation_id),
      entityType: String(r.entity_type) as 'journal' | 'reminder',
      payload: JSON.parse(String(r.payload_json)),
      createdAt: Number(r.created_at),
    })) as OutboxMutation[];
  }

  async removeOutbox(mutationIds: string[]): Promise<void> {
    if (mutationIds.length === 0) return;
    const placeholders = mutationIds.map(() => '?').join(',');
    await this.getDb().run(`DELETE FROM outbox WHERE mutation_id IN (${placeholders})`, mutationIds);
  }

  async countOutbox(): Promise<number> {
    const res = await this.getDb().query('SELECT COUNT(*) as cnt FROM outbox');
    return Number(res.values?.[0]?.cnt ?? 0);
  }

  async clearSyncedDataExcept(keepJournalIds: string[], keepReminderIds: string[]): Promise<void> {
    const db = this.getDb();
    const keepJ = new Set(keepJournalIds);
    const keepR = new Set(keepReminderIds);

    if (keepJ.size === 0) {
      await db.run('DELETE FROM journals');
    } else {
      const jRows = await db.query('SELECT id FROM journals');
      const deleteJIds = (jRows.values ?? [])
        .map((r) => String(r.id))
        .filter((id) => !keepJ.has(id));
      for (let i = 0; i < deleteJIds.length; i += 400) {
        const chunk = deleteJIds.slice(i, i + 400);
        const placeholders = chunk.map(() => '?').join(',');
        await db.run(`DELETE FROM journals WHERE id IN (${placeholders})`, chunk);
      }
    }

    if (keepR.size === 0) {
      await db.run('DELETE FROM reminders');
    } else {
      const rRows = await db.query('SELECT id FROM reminders');
      const deleteRIds = (rRows.values ?? [])
        .map((r) => String(r.id))
        .filter((id) => !keepR.has(id));
      for (let i = 0; i < deleteRIds.length; i += 400) {
        const chunk = deleteRIds.slice(i, i + 400);
        const placeholders = chunk.map(() => '?').join(',');
        await db.run(`DELETE FROM reminders WHERE id IN (${placeholders})`, chunk);
      }
    }
  }

  async clearUserData(): Promise<void> {
    await this.getDb().execute(`
      DELETE FROM journals;
      DELETE FROM reminders;
      DELETE FROM conflicts;
      DELETE FROM outbox;
    `);
  }
}

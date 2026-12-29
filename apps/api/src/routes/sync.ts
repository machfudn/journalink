import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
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
import {
  ErrorResponseSchema,
  ResolveConflictRequestSchema,
  ResolveConflictResponseSchema,
  SyncPullQuerySchema,
  SyncPullResponseSchema,
  SyncPushRequestSchema,
  SyncPushResponseSchema,
} from '../openapi/schemas.js';

export const syncRoutes = new OpenAPIHono<AppEnv>();

syncRoutes.use('*', requireAuth);

const JOURNAL_ENTRY_COLUMNS =
  'id, user_id, local_date, title, title_hlc, body, body_hlc, mood, mood_hlc, tags_json, tags_hlc, deleted_at, deleted_hlc, updated_hlc, server_seq, created_at';
const REMINDER_COLUMNS =
  'id, user_id, local_date, local_date_hlc, due_time, due_time_hlc, title, title_hlc, notes, notes_hlc, completed_at, completed_hlc, deleted_at, deleted_hlc, updated_hlc, server_seq, created_at';
const CONFLICT_SNAPSHOT_COLUMNS =
  'id, user_id, entity_type, entity_id, local_date, losing_title, losing_body, losing_hlc, winning_hlc, resolved_at, server_seq, created_at';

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

async function bumpServerSeq(db: D1Database, userId: string, delta = 1): Promise<number> {
  await db
    .prepare('INSERT INTO sync_counters (user_id, last_seq) VALUES (?, 0) ON CONFLICT(user_id) DO NOTHING')
    .bind(userId)
    .run();
  const updated = await db
    .prepare('UPDATE sync_counters SET last_seq = last_seq + ? WHERE user_id = ? RETURNING last_seq')
    .bind(delta, userId)
    .first<{ last_seq: number }>();
  return updated?.last_seq ?? delta;
}

export function computePullNextCursor(
  cursor: number,
  limit: number,
  journalSeqs: number[],
  reminderSeqs: number[],
  conflictSeqs: number[],
): { nextCursor: number; hasMore: boolean } {
  const jFull = journalSeqs.length === limit;
  const rFull = reminderSeqs.length === limit;
  const cFull = conflictSeqs.length === limit;
  const hasMore = jFull || rFull || cFull;

  if (hasMore) {
    const saturatedMaxes: number[] = [];
    if (jFull && journalSeqs.length > 0) saturatedMaxes.push(journalSeqs[journalSeqs.length - 1]!);
    if (rFull && reminderSeqs.length > 0) saturatedMaxes.push(reminderSeqs[reminderSeqs.length - 1]!);
    if (cFull && conflictSeqs.length > 0) saturatedMaxes.push(conflictSeqs[conflictSeqs.length - 1]!);
    const safeCursor = saturatedMaxes.length > 0 ? Math.min(...saturatedMaxes) : cursor;
    return { nextCursor: Math.max(cursor, safeCursor), hasMore: true };
  }

  let nextCursor = cursor;
  for (const seq of journalSeqs) nextCursor = Math.max(nextCursor, seq);
  for (const seq of reminderSeqs) nextCursor = Math.max(nextCursor, seq);
  for (const seq of conflictSeqs) nextCursor = Math.max(nextCursor, seq);
  return { nextCursor, hasMore: false };
}

const syncPushRoute = createRoute({
  method: 'post',
  path: '/push',
  tags: ['Sync'],
  summary: 'Push batch mutasi sinkronisasi',
  description:
    'Mengirim hingga 50 mutasi outbox (jurnal atau pengingat) untuk digabung secara idempoten dengan algoritma HLC. Mengembalikan daftar mutationId yang di-ack, snapshot konflik jika ada, dan serverSeq terbaru.',
  security: [{ BearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: SyncPushRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Batch mutasi berhasil diproses',
      content: { 'application/json': { schema: SyncPushResponseSchema } },
    },
    400: {
      description: 'Payload sync tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Autentikasi diperlukan atau token tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

syncRoutes.openapi(
  syncPushRoute,
  async (c) => {
  const { userId } = c.get('auth');
  const rawBody = await c.req.json().catch(() => null);
  const parsed = syncPushRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Payload sync tidak valid', details: parsed.error.flatten() }, 400);
  }

  const db = c.env.DB;
  const mutations = parsed.data.mutations;
  const ackedIds: string[] = [];
  const conflicts: ConflictSnapshot[] = [];
  const nowMs = Date.now();

  if (mutations.length === 0) {
    const counter = await db
      .prepare('SELECT last_seq FROM sync_counters WHERE user_id = ?')
      .bind(userId)
      .first<{ last_seq: number }>();
    return c.json({ ackedIds, conflicts, serverSeq: counter?.last_seq ?? 0 }, 200);
  }

  // 1. Prefetch processed_mutations, existing journals, and existing reminders in parallel
  const mutationIds = Array.from(new Set(mutations.map((m) => m.mutationId)));
  const journalIds = Array.from(
    new Set(mutations.filter((m) => m.entityType === 'journal').map((m) => m.payload.id)),
  );
  const journalDates = Array.from(
    new Set(mutations.filter((m) => m.entityType === 'journal').map((m) => m.payload.localDate)),
  );
  const reminderIds = Array.from(
    new Set(mutations.filter((m) => m.entityType === 'reminder').map((m) => m.payload.id)),
  );

  const inClause = (items: string[]) => items.map(() => '?').join(',');

  const [seenRes, journalsRes, activeJournalsByDateRes, remindersRes] = await Promise.all([
    db
      .prepare(`SELECT mutation_id FROM processed_mutations WHERE user_id = ? AND mutation_id IN (${inClause(mutationIds)})`)
      .bind(userId, ...mutationIds)
      .all<{ mutation_id: string }>(),
    journalIds.length > 0
      ? db
          .prepare(`SELECT ${JOURNAL_ENTRY_COLUMNS} FROM journal_entries WHERE user_id = ? AND id IN (${inClause(journalIds)})`)
          .bind(userId, ...journalIds)
          .all<JournalRow>()
      : Promise.resolve({ results: [] as JournalRow[] }),
    journalDates.length > 0
      ? db
          .prepare(
            `SELECT ${JOURNAL_ENTRY_COLUMNS} FROM journal_entries WHERE user_id = ? AND deleted_at IS NULL AND local_date IN (${inClause(journalDates)})`,
          )
          .bind(userId, ...journalDates)
          .all<JournalRow>()
      : Promise.resolve({ results: [] as JournalRow[] }),
    reminderIds.length > 0
      ? db
          .prepare(`SELECT ${REMINDER_COLUMNS} FROM reminders WHERE user_id = ? AND id IN (${inClause(reminderIds)})`)
          .bind(userId, ...reminderIds)
          .all<ReminderRow>()
      : Promise.resolve({ results: [] as ReminderRow[] }),
  ]);

  const seenSet = new Set((seenRes.results ?? []).map((r) => r.mutation_id));
  const journalMap = new Map<string, JournalEntry>(
    (journalsRes.results ?? []).map((r) => [r.id, rowToJournal(r)]),
  );
  const activeJournalByDate = new Map<string, JournalEntry>();
  for (const row of activeJournalsByDateRes.results ?? []) {
    const entry = rowToJournal(row);
    journalMap.set(entry.id, entry);
    const current = activeJournalByDate.get(entry.localDate);
    if (!current || entry.updatedHlc > current.updatedHlc) {
      activeJournalByDate.set(entry.localDate, entry);
    }
  }
  const reminderMap = new Map<string, Reminder>(
    (remindersRes.results ?? []).map((r) => [r.id, rowToReminder(r)]),
  );

  // 2. Merge in memory while preserving intra-batch ordering & idempotency
  type PendingJournalWrite = { merged: JournalEntry };
  type PendingReminderWrite = { merged: Reminder };
  type PendingConflictWrite = { conflict: Omit<ConflictSnapshot, 'serverSeq'> };

  const pendingWrites: Array<
    | { kind: 'journal'; data: PendingJournalWrite }
    | { kind: 'reminder'; data: PendingReminderWrite }
    | { kind: 'conflict'; data: PendingConflictWrite }
  > = [];
  const newlyProcessedMutationIds: string[] = [];

  for (const mutation of mutations) {
    if (seenSet.has(mutation.mutationId)) {
      ackedIds.push(mutation.mutationId);
      continue;
    }
    seenSet.add(mutation.mutationId);

    if (mutation.entityType === 'journal') {
      const existingById = journalMap.get(mutation.payload.id) ?? null;
      const existingByDate =
        !existingById && mutation.payload.deletedAt === null
          ? (activeJournalByDate.get(mutation.payload.localDate) ?? null)
          : null;
      const existing = existingById ?? existingByDate;
      const incoming =
        existingByDate
          ? { ...mutation.payload, id: existingByDate.id }
          : mutation.payload;

      const result = mergeJournalEntry(existing, incoming, userId, nowMs);
      if (result.changed) {
        journalMap.set(result.merged.id, result.merged);
        if (result.merged.deletedAt === null) {
          activeJournalByDate.set(result.merged.localDate, result.merged);
        } else if (activeJournalByDate.get(result.merged.localDate)?.id === result.merged.id) {
          activeJournalByDate.delete(result.merged.localDate);
        }
        pendingWrites.push({ kind: 'journal', data: { merged: result.merged } });
      }
      if (result.conflictSnapshot) {
        pendingWrites.push({ kind: 'conflict', data: { conflict: result.conflictSnapshot } });
      }
    } else if (mutation.entityType === 'reminder') {
      const existing = reminderMap.get(mutation.payload.id) ?? null;
      const result = mergeReminder(existing, mutation.payload, userId, nowMs);
      if (result.changed) {
        reminderMap.set(result.merged.id, result.merged);
        pendingWrites.push({ kind: 'reminder', data: { merged: result.merged } });
      }
    }

    newlyProcessedMutationIds.push(mutation.mutationId);
    ackedIds.push(mutation.mutationId);
  }

  // 3. Allocate a contiguous sequence range in a single atomic counter update
  const neededSeq = pendingWrites.length;
  let latestSeq = 0;
  let nextSeq = 0;

  if (neededSeq > 0) {
    const endSeq = await bumpServerSeq(db, userId, neededSeq);
    latestSeq = endSeq;
    nextSeq = endSeq - neededSeq + 1;
  } else {
    const counter = await db
      .prepare('SELECT last_seq FROM sync_counters WHERE user_id = ?')
      .bind(userId)
      .first<{ last_seq: number }>();
    latestSeq = counter?.last_seq ?? 0;
  }

  // 4. Build and execute a single D1 batch for all writes + processed_mutations
  const statements: D1PreparedStatement[] = [];

  for (const w of pendingWrites) {
    const seq = nextSeq++;
    if (w.kind === 'journal') {
      const m = w.data.merged;
      statements.push(
        db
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
          ),
      );
    } else if (w.kind === 'reminder') {
      const m = w.data.merged;
      statements.push(
        db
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
          ),
      );
    } else {
      const cf = w.data.conflict;
      statements.push(
        db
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
            seq,
            cf.createdAt,
          ),
      );
      conflicts.push({ ...cf, serverSeq: seq });
    }
  }

  for (const mutationId of newlyProcessedMutationIds) {
    statements.push(
      db
        .prepare('INSERT OR IGNORE INTO processed_mutations (mutation_id, user_id, created_at) VALUES (?, ?, ?)')
        .bind(mutationId, userId, nowMs),
    );
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }

  return c.json({ ackedIds, conflicts, serverSeq: latestSeq }, 200);
},
  (result, c) => {
    if (!result.success) {
      return c.json({ error: 'Payload sync tidak valid', details: result.error.flatten() }, 400);
    }
  },
);

const syncPullRoute = createRoute({
  method: 'get',
  path: '/pull',
  tags: ['Sync'],
  summary: 'Pull perubahan inkremental dari server',
  description:
    'Mengambil perubahan entri jurnal, pengingat, dan snapshot konflik yang memiliki `serverSeq > cursor`. Jika `resetRequired: true`, client harus melakukan resync penuh dari cursor 0.',
  security: [{ BearerAuth: [] }],
  request: {
    query: SyncPullQuerySchema,
  },
  responses: {
    200: {
      description: 'Data perubahan berhasil diambil',
      content: { 'application/json': { schema: SyncPullResponseSchema } },
    },
    400: {
      description: 'Parameter pull tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Autentikasi diperlukan atau token tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

syncRoutes.openapi(
  syncPullRoute,
  async (c) => {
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

  const [counterRes, journalsRes, remindersRes, conflictsRes] = await Promise.all([
    cursor > 0
      ? db
          .prepare('SELECT purged_up_to_seq FROM sync_counters WHERE user_id = ?')
          .bind(userId)
          .first<{ purged_up_to_seq: number }>()
      : Promise.resolve(null),
    db
      .prepare(`SELECT ${JOURNAL_ENTRY_COLUMNS} FROM journal_entries WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?`)
      .bind(userId, cursor, limit)
      .all<JournalRow>(),
    db
      .prepare(`SELECT ${REMINDER_COLUMNS} FROM reminders WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?`)
      .bind(userId, cursor, limit)
      .all<ReminderRow>(),
    db
      .prepare(`SELECT ${CONFLICT_SNAPSHOT_COLUMNS} FROM conflict_snapshots WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?`)
      .bind(userId, cursor, limit)
      .all<ConflictRow>(),
  ]);

  if (cursor > 0) {
    const purgedUpToSeq = counterRes?.purged_up_to_seq ?? 0;
    if (cursor < purgedUpToSeq) {
      return c.json(
        {
          journalEntries: [],
          reminders: [],
          conflictSnapshots: [],
          nextCursor: 0,
          hasMore: false,
          resetRequired: true,
        },
        200,
      );
    }
  }

  const journalEntries = (journalsRes.results ?? []).map(rowToJournal);
  const reminders = (remindersRes.results ?? []).map(rowToReminder);
  const conflictSnapshots = (conflictsRes.results ?? []).map(rowToConflict);

  const { nextCursor, hasMore } = computePullNextCursor(
    cursor,
    limit,
    journalEntries.map((j) => j.serverSeq),
    reminders.map((r) => r.serverSeq),
    conflictSnapshots.map((cf) => cf.serverSeq),
  );

  return c.json(
    {
      journalEntries,
      reminders,
      conflictSnapshots,
      nextCursor,
      hasMore,
    },
    200,
  );
},
  (result, c) => {
    if (!result.success) {
      return c.json({ error: 'Parameter pull tidak valid' }, 400);
    }
  },
);

const resolveConflictRoute = createRoute({
  method: 'post',
  path: '/conflicts/resolve',
  tags: ['Sync'],
  summary: 'Tandai konflik jurnal telah diselesaikan',
  description:
    'Memperbarui `resolved_at` dan menaikkan `server_seq` pada snapshot konflik jurnal milik pengguna.',
  security: [{ BearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: ResolveConflictRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Konflik berhasil ditandai selesai',
      content: { 'application/json': { schema: ResolveConflictResponseSchema } },
    },
    400: {
      description: 'snapshotId tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Autentikasi diperlukan atau token tidak valid',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

syncRoutes.openapi(
  resolveConflictRoute,
  async (c) => {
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

  return c.json({ ok: true as const, serverSeq: seq }, 200);
},
  (result, c) => {
    if (!result.success) {
      return c.json({ error: 'snapshotId tidak valid' }, 400);
    }
  },
);

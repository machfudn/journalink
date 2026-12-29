import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { compareHlc, type ConflictSnapshot, type JournalEntry, type OutboxMutation, type Reminder } from '@journalink/shared/core';
import type { StorageAdapter } from './adapter.js';

interface JournalinkDB extends DBSchema {
  meta: {
    key: string;
    value: { key: string; value: string };
  };
  journals: {
    key: string;
    value: JournalEntry;
    indexes: { by_date: string; by_server_seq: number };
  };
  reminders: {
    key: string;
    value: Reminder;
    indexes: { by_date: string; by_date_time: [string, string]; by_server_seq: number };
  };
  conflicts: {
    key: string;
    value: ConflictSnapshot;
    indexes: { by_date: string };
  };
  outbox: {
    key: string;
    value: OutboxMutation;
    indexes: { by_created: number };
  };
}

export class IndexedDbStorage implements StorageAdapter {
  private db: IDBPDatabase<JournalinkDB> | null = null;

  async init(): Promise<void> {
    if (this.db) return;
    this.db = await openDB<JournalinkDB>('journalink-local', 3, {
      upgrade(db, oldVersion, _newVersion, tx) {
        if (oldVersion < 1) {
          db.createObjectStore('meta', { keyPath: 'key' });
          const journals = db.createObjectStore('journals', { keyPath: 'id' });
          journals.createIndex('by_date', 'localDate');
          const reminders = db.createObjectStore('reminders', { keyPath: 'id' });
          reminders.createIndex('by_date', 'localDate');
          const conflicts = db.createObjectStore('conflicts', { keyPath: 'id' });
          conflicts.createIndex('by_date', 'localDate');
          const outbox = db.createObjectStore('outbox', { keyPath: 'mutationId' });
          outbox.createIndex('by_created', 'createdAt');
        }
        if (oldVersion < 2) {
          const journals = tx.objectStore('journals');
          if (!journals.indexNames.contains('by_server_seq')) {
            journals.createIndex('by_server_seq', 'serverSeq');
          }
          const reminders = tx.objectStore('reminders');
          if (!reminders.indexNames.contains('by_server_seq')) {
            reminders.createIndex('by_server_seq', 'serverSeq');
          }
        }
        if (oldVersion < 3) {
          const reminders = tx.objectStore('reminders');
          if (!reminders.indexNames.contains('by_date_time')) {
            reminders.createIndex('by_date_time', ['localDate', 'dueTime']);
          }
        }
      },
    });
  }

  private getDb(): IDBPDatabase<JournalinkDB> {
    if (!this.db) throw new Error('IndexedDB belum diinisialisasi');
    return this.db;
  }

  async getMeta(key: string): Promise<string | null> {
    const row = await this.getDb().get('meta', key);
    return row?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.getDb().put('meta', { key, value });
  }

  async getJournalByDate(localDate: string): Promise<JournalEntry | null> {
    const all = await this.getDb().getAllFromIndex('journals', 'by_date', localDate);
    const active = all.filter((j) => j.deletedAt === null);
    if (active.length === 0) return null;
    active.sort(
      (a, b) =>
        compareHlc(b.updatedHlc, a.updatedHlc) ||
        b.serverSeq - a.serverSeq ||
        b.id.localeCompare(a.id),
    );
    return active[0] ?? null;
  }

  async getJournalsByIds(ids: string[]): Promise<JournalEntry[]> {
    if (ids.length === 0) return [];
    const tx = this.getDb().transaction('journals', 'readonly');
    const results = await Promise.all(ids.map((id) => tx.store.get(id)));
    await tx.done;
    return results.filter((j): j is JournalEntry => j !== undefined);
  }

  async getJournalsInRange(startDate: string, endDate: string): Promise<JournalEntry[]> {
    const range = IDBKeyRange.bound(startDate, endDate);
    const all = await this.getDb().getAllFromIndex('journals', 'by_date', range);
    return all.filter((j) => j.deletedAt === null);
  }

  async getJournalDatesInRange(startDate: string, endDate: string): Promise<string[]> {
    const entries = await this.getJournalsInRange(startDate, endDate);
    return Array.from(new Set(entries.map((j) => j.localDate)));
  }

  async getAllActiveJournals(): Promise<JournalEntry[]> {
    const all = await this.getDb().getAll('journals');
    return all.filter((j) => j.deletedAt === null);
  }

  async upsertJournal(entry: JournalEntry): Promise<void> {
    const plain: JournalEntry = {
      ...entry,
      tags: Array.from(entry.tags ?? [], String),
    };
    await this.getDb().put('journals', plain);
  }

  async upsertJournalsBatch(entries: JournalEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const tx = this.getDb().transaction('journals', 'readwrite');
    await Promise.all(
      entries.map((entry) =>
        tx.store.put({
          ...entry,
          tags: Array.from(entry.tags ?? [], String),
        }),
      ),
    );
    await tx.done;
  }

  async getRemindersByDate(localDate: string): Promise<Reminder[]> {
    const range = IDBKeyRange.bound([localDate, ''], [localDate, '\uffff']);
    const all = await this.getDb().getAllFromIndex('reminders', 'by_date_time', range);
    return all.filter((r) => r.deletedAt === null);
  }

  async getRemindersByIds(ids: string[]): Promise<Reminder[]> {
    if (ids.length === 0) return [];
    const tx = this.getDb().transaction('reminders', 'readonly');
    const results = await Promise.all(ids.map((id) => tx.store.get(id)));
    await tx.done;
    return results.filter((r): r is Reminder => r !== undefined);
  }

  async getRemindersInRange(startDate: string, endDate: string): Promise<Reminder[]> {
    const range = IDBKeyRange.bound(startDate, endDate);
    const all = await this.getDb().getAllFromIndex('reminders', 'by_date', range);
    return all.filter((r) => r.deletedAt === null);
  }

  async getReminderCountsInRange(startDate: string, endDate: string): Promise<Record<string, number>> {
    const reminders = await this.getRemindersInRange(startDate, endDate);
    const counts: Record<string, number> = {};
    for (const r of reminders) {
      counts[r.localDate] = (counts[r.localDate] ?? 0) + 1;
    }
    return counts;
  }

  async getLocalDataCounts(): Promise<{ journalCount: number; reminderCount: number; pendingCount: number }> {
    const db = this.getDb();
    const countActive = async (storeName: 'journals' | 'reminders'): Promise<number> => {
      const tx = db.transaction(storeName, 'readonly');
      let count = 0;
      let cursor = await tx.store.openCursor();
      while (cursor) {
        if (cursor.value.deletedAt === null) count += 1;
        cursor = await cursor.continue();
      }
      await tx.done;
      return count;
    };
    const [journalCount, reminderCount, pendingCount] = await Promise.all([
      countActive('journals'),
      countActive('reminders'),
      this.countOutbox(),
    ]);
    return { journalCount, reminderCount, pendingCount };
  }

  async getAllActiveReminders(): Promise<Reminder[]> {
    const all = await this.getDb().getAll('reminders');
    return all
      .filter((r) => r.deletedAt === null)
      .sort((a, b) => b.localDate.localeCompare(a.localDate) || a.dueTime.localeCompare(b.dueTime));
  }

  async getUpcomingActiveReminders(): Promise<Reminder[]> {
    const tx = this.getDb().transaction('reminders', 'readonly');
    const results: Reminder[] = [];
    let cursor = await tx.store.openCursor();
    while (cursor) {
      const r = cursor.value;
      if (r.deletedAt === null && r.completedAt === null) {
        results.push(r);
      }
      cursor = await cursor.continue();
    }
    await tx.done;
    return results;
  }

  async upsertReminder(reminder: Reminder): Promise<void> {
    await this.getDb().put('reminders', { ...reminder });
  }

  async upsertRemindersBatch(reminders: Reminder[]): Promise<void> {
    if (reminders.length === 0) return;
    const tx = this.getDb().transaction('reminders', 'readwrite');
    await Promise.all(reminders.map((r) => tx.store.put({ ...r })));
    await tx.done;
  }

  async getUnresolvedConflicts(): Promise<ConflictSnapshot[]> {
    const tx = this.getDb().transaction('conflicts', 'readonly');
    const results: ConflictSnapshot[] = [];
    let cursor = await tx.store.openCursor();
    while (cursor) {
      if (cursor.value.resolvedAt === null) {
        results.push(cursor.value);
      }
      cursor = await cursor.continue();
    }
    await tx.done;
    return results.sort((a, b) => b.createdAt - a.createdAt);
  }

  async upsertConflict(snapshot: ConflictSnapshot): Promise<void> {
    await this.getDb().put('conflicts', snapshot);
  }

  async markConflictResolved(id: string, resolvedAt: number): Promise<void> {
    const db = this.getDb();
    const existing = await db.get('conflicts', id);
    if (existing) {
      await db.put('conflicts', { ...existing, resolvedAt });
    }
  }

  async enqueueOutbox(mutation: OutboxMutation): Promise<void> {
    const plain: OutboxMutation =
      mutation.entityType === 'journal'
        ? {
            ...mutation,
            payload: {
              ...mutation.payload,
              tags: Array.from(mutation.payload.tags ?? [], String),
            },
          }
        : {
            ...mutation,
            payload: { ...mutation.payload },
          };
    await this.getDb().put('outbox', plain);
  }

  async getOutbox(limit = 50): Promise<OutboxMutation[]> {
    const all = await this.getDb().getAllFromIndex('outbox', 'by_created');
    return all.slice(0, limit);
  }

  async removeOutbox(mutationIds: string[]): Promise<void> {
    if (mutationIds.length === 0) return;
    const tx = this.getDb().transaction('outbox', 'readwrite');
    await Promise.all(mutationIds.map((id) => tx.store.delete(id)));
    await tx.done;
  }

  async countOutbox(): Promise<number> {
    return this.getDb().count('outbox');
  }

  async clearSyncedDataExcept(keepJournalIds: string[], keepReminderIds: string[]): Promise<void> {
    const db = this.getDb();
    const keepJ = new Set(keepJournalIds);
    const keepR = new Set(keepReminderIds);
    const tx = db.transaction(['journals', 'reminders'], 'readwrite');
    const [jKeys, rKeys] = await Promise.all([
      tx.objectStore('journals').getAllKeys(),
      tx.objectStore('reminders').getAllKeys(),
    ]);
    await Promise.all([
      ...jKeys.filter((id) => !keepJ.has(id)).map((id) => tx.objectStore('journals').delete(id)),
      ...rKeys.filter((id) => !keepR.has(id)).map((id) => tx.objectStore('reminders').delete(id)),
    ]);
    await tx.done;
  }

  async clearUserData(): Promise<void> {
    const db = this.getDb();
    const tx = db.transaction(['journals', 'reminders', 'conflicts', 'outbox'], 'readwrite');
    await Promise.all([
      tx.objectStore('journals').clear(),
      tx.objectStore('reminders').clear(),
      tx.objectStore('conflicts').clear(),
      tx.objectStore('outbox').clear(),
    ]);
    await tx.done;
  }
}

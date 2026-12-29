import { Capacitor } from '@capacitor/core';
import {
  createHlc,
  mergeJournalEntry,
  mergeReminder,
  nextHlc,
  receiveHlc,
  type HlcState,
  type JournalEntry,
  type Mood,
  type Reminder,
} from '@journalink/shared/core';
import { getStorage, type StorageAdapter } from '../storage/index.js';
import { resetFiredWebReminders } from '../notify/web.js';
import { pullSyncApi, pushSyncApi, resolveConflictApi, SessionExpiredError } from './api.js';

async function callRescheduleNative(reminders: Reminder[]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const { rescheduleNativeReminders } = await import('../notify/native.js');
  await rescheduleNativeReminders(reminders);
}

async function callCancelAllNative(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const { cancelAllNativeReminders } = await import('../notify/native.js');
  await cancelAllNativeReminders();
}

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

function toPlainJournal(entry: JournalEntry): JournalEntry {
  return {
    id: String(entry.id),
    userId: String(entry.userId),
    localDate: String(entry.localDate),
    title: String(entry.title),
    titleHlc: String(entry.titleHlc),
    body: String(entry.body),
    bodyHlc: String(entry.bodyHlc),
    mood: entry.mood,
    moodHlc: String(entry.moodHlc),
    tags: Array.from(entry.tags ?? [], String),
    tagsHlc: String(entry.tagsHlc),
    deletedAt: entry.deletedAt,
    deletedHlc: String(entry.deletedHlc),
    updatedHlc: String(entry.updatedHlc),
    serverSeq: Number(entry.serverSeq ?? 0),
    createdAt: Number(entry.createdAt),
  };
}

function toPlainReminder(reminder: Reminder): Reminder {
  return {
    id: String(reminder.id),
    userId: String(reminder.userId),
    localDate: String(reminder.localDate),
    localDateHlc: String(reminder.localDateHlc),
    dueTime: String(reminder.dueTime),
    dueTimeHlc: String(reminder.dueTimeHlc),
    title: String(reminder.title),
    titleHlc: String(reminder.titleHlc),
    notes: String(reminder.notes),
    notesHlc: String(reminder.notesHlc),
    completedAt: reminder.completedAt,
    completedHlc: String(reminder.completedHlc),
    deletedAt: reminder.deletedAt,
    deletedHlc: String(reminder.deletedHlc),
    updatedHlc: String(reminder.updatedHlc),
    serverSeq: Number(reminder.serverSeq ?? 0),
    createdAt: Number(reminder.createdAt),
  };
}

export class SyncEngine {
  private storage: StorageAdapter | null = null;
  private hlcState: HlcState = createHlc('dev000');
  private deviceId = 'dev000';
  private isSyncing = false;
  private isAuthenticated = false;
  private resyncQueued = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCompletedSyncAt = 0;

  onStateChange?: (info: { status: SyncStatus; pendingCount: number; lastSyncedAt: number | null; error?: string }) => void;
  onDataUpdated?: (info?: { pulledReminders?: boolean }) => void;

  async init(): Promise<void> {
    this.storage = await getStorage();
    let devId = await this.storage.getMeta('deviceId');
    if (!devId) {
      devId = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
      await this.storage.setMeta('deviceId', devId);
    }
    this.deviceId = devId;

    const savedHlc = await this.storage.getMeta('hlcWallMs');
    this.hlcState = createHlc(devId, savedHlc ? Number(savedHlc) : Date.now());
  }

  getDeviceId(): string {
    return this.deviceId;
  }

  setAuthenticated(value: boolean): void {
    this.isAuthenticated = value;
    if (!value) {
      this.resyncQueued = false;
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
    }
  }

  private async mintHlc(): Promise<string> {
    const hlc = nextHlc(this.hlcState, Date.now());
    await this.storage?.setMeta('hlcWallMs', String(this.hlcState.wallMs));
    return hlc;
  }

  private async requireStorage(): Promise<StorageAdapter> {
    if (!this.storage) await this.init();
    return this.storage!;
  }

  async saveJournal(params: {
    userId: string;
    localDate: string;
    title: string;
    body: string;
    mood: Mood | null;
    tags: string[];
  }): Promise<JournalEntry> {
    const storage = await this.requireStorage();
    const existing = await storage.getJournalByDate(params.localDate);
    const now = Date.now();
    const hlc = await this.mintHlc();

    const plainTags = Array.from(params.tags ?? [], String);
    const entry: JournalEntry = existing
      ? {
          ...toPlainJournal(existing),
          title: params.title,
          titleHlc: params.title !== existing.title ? hlc : existing.titleHlc,
          body: params.body,
          bodyHlc: params.body !== existing.body ? hlc : existing.bodyHlc,
          mood: params.mood,
          moodHlc: params.mood !== existing.mood ? hlc : existing.moodHlc,
          tags: plainTags,
          tagsHlc:
            JSON.stringify(plainTags) !== JSON.stringify(existing.tags) ? hlc : existing.tagsHlc,
          updatedHlc: hlc,
        }
      : {
          id: `j_${params.localDate}_${crypto.randomUUID().slice(0, 8)}`,
          userId: params.userId,
          localDate: params.localDate,
          title: params.title,
          titleHlc: hlc,
          body: params.body,
          bodyHlc: hlc,
          mood: params.mood,
          moodHlc: hlc,
          tags: plainTags,
          tagsHlc: hlc,
          deletedAt: null,
          deletedHlc: '',
          updatedHlc: hlc,
          serverSeq: 0,
          createdAt: now,
        };

    await storage.upsertJournal(entry);
    await storage.enqueueOutbox({
      mutationId: crypto.randomUUID(),
      entityType: 'journal',
      createdAt: now,
      payload: {
        id: entry.id,
        localDate: entry.localDate,
        title: entry.title,
        titleHlc: entry.titleHlc,
        body: entry.body,
        bodyHlc: entry.bodyHlc,
        mood: entry.mood,
        moodHlc: entry.moodHlc,
        tags: entry.tags,
        tagsHlc: entry.tagsHlc,
        deletedAt: entry.deletedAt,
        deletedHlc: entry.deletedHlc,
        updatedHlc: entry.updatedHlc,
        baseHlc: existing?.updatedHlc ?? null,
        createdAt: entry.createdAt,
      },
    });

    await this.notifyPendingCount();
    this.scheduleSync();
    return entry;
  }

  async deleteJournal(entry: JournalEntry): Promise<void> {
    const storage = await this.requireStorage();
    const hlc = await this.mintHlc();
    const now = Date.now();
    const plain = toPlainJournal(entry);
    const updated: JournalEntry = {
      ...plain,
      title: '',
      body: '',
      mood: null,
      tags: [],
      deletedAt: now,
      deletedHlc: hlc,
      updatedHlc: hlc,
    };
    await storage.upsertJournal(updated);
    await storage.enqueueOutbox({
      mutationId: crypto.randomUUID(),
      entityType: 'journal',
      createdAt: now,
      payload: {
        ...updated,
        tags: [],
        baseHlc: plain.updatedHlc,
      },
    });
    await this.notifyPendingCount();
    this.scheduleSync();
  }

  async saveReminder(params: {
    userId: string;
    existing?: Reminder | null;
    localDate: string;
    dueTime: string;
    title: string;
    notes: string;
    completedAt: number | null;
  }): Promise<Reminder> {
    const storage = await this.requireStorage();
    const existing = params.existing ?? null;
    const hlc = await this.mintHlc();
    const now = Date.now();

    const reminder: Reminder = existing
      ? {
          ...toPlainReminder(existing),
          localDate: params.localDate,
          localDateHlc: params.localDate !== existing.localDate ? hlc : existing.localDateHlc,
          dueTime: params.dueTime,
          dueTimeHlc: params.dueTime !== existing.dueTime ? hlc : existing.dueTimeHlc,
          title: params.title,
          titleHlc: params.title !== existing.title ? hlc : existing.titleHlc,
          notes: params.notes,
          notesHlc: params.notes !== existing.notes ? hlc : existing.notesHlc,
          completedAt: params.completedAt,
          completedHlc: params.completedAt !== existing.completedAt ? hlc : existing.completedHlc,
          updatedHlc: hlc,
        }
      : {
          id: `r_${crypto.randomUUID().slice(0, 12)}`,
          userId: params.userId,
          localDate: params.localDate,
          localDateHlc: hlc,
          dueTime: params.dueTime,
          dueTimeHlc: hlc,
          title: params.title,
          titleHlc: hlc,
          notes: params.notes,
          notesHlc: hlc,
          completedAt: params.completedAt,
          completedHlc: hlc,
          deletedAt: null,
          deletedHlc: '',
          updatedHlc: hlc,
          serverSeq: 0,
          createdAt: now,
        };

    await storage.upsertReminder(reminder);
    await storage.enqueueOutbox({
      mutationId: crypto.randomUUID(),
      entityType: 'reminder',
      createdAt: now,
      payload: { ...reminder },
    });

    if (Capacitor.isNativePlatform()) {
      const upcoming = await storage.getUpcomingActiveReminders();
      await callRescheduleNative(upcoming);
    }
    await this.notifyPendingCount();
    this.scheduleSync();
    return reminder;
  }

  async deleteReminder(reminder: Reminder): Promise<void> {
    const storage = await this.requireStorage();
    const hlc = await this.mintHlc();
    const now = Date.now();
    const updated: Reminder = {
      ...toPlainReminder(reminder),
      title: '',
      notes: '',
      deletedAt: now,
      deletedHlc: hlc,
      updatedHlc: hlc,
    };
    await storage.upsertReminder(updated);
    await storage.enqueueOutbox({
      mutationId: crypto.randomUUID(),
      entityType: 'reminder',
      createdAt: now,
      payload: { ...updated },
    });
    if (Capacitor.isNativePlatform()) {
      const upcoming = await storage.getUpcomingActiveReminders();
      await callRescheduleNative(upcoming);
    }
    await this.notifyPendingCount();
    this.scheduleSync();
  }

  async resolveConflict(snapshotId: string): Promise<void> {
    const storage = await this.requireStorage();
    await storage.markConflictResolved(snapshotId, Date.now());
    if (navigator.onLine) {
      await resolveConflictApi(snapshotId).catch(() => {});
    }
    this.onDataUpdated?.();
  }

  async clearAllUserData(): Promise<void> {
    const storage = await this.requireStorage();
    await storage.clearUserData();
    await storage.setMeta('pullCursor', '0');
    await storage.setMeta('lastSyncedAt', '');
    await callCancelAllNative();
    resetFiredWebReminders();
    await this.notifyPendingCount();
  }

  async clearSyncedUserDataOnly(): Promise<number> {
    const storage = await this.requireStorage();
    const pendingOutbox = await storage.getOutbox(1000);
    const keepJournalIds = pendingOutbox
      .filter((m) => m.entityType === 'journal')
      .map((m) => m.payload.id);
    const keepReminderIds = pendingOutbox
      .filter((m) => m.entityType === 'reminder')
      .map((m) => m.payload.id);
    await storage.clearSyncedDataExcept(keepJournalIds, keepReminderIds);
    await storage.setMeta('pullCursor', '0');
    await storage.setMeta('lastSyncedAt', '');
    resetFiredWebReminders();
    if (Capacitor.isNativePlatform()) {
      const upcoming = await storage.getUpcomingActiveReminders();
      if (upcoming.length > 0) {
        await callRescheduleNative(upcoming);
      } else {
        await callCancelAllNative();
      }
    }
    await this.notifyPendingCount();
    return pendingOutbox.length;
  }

  async getLocalDataSummary(): Promise<{ journalCount: number; reminderCount: number; pendingCount: number }> {
    const storage = await this.requireStorage();
    return storage.getLocalDataCounts();
  }

  private async notifyPendingCount(): Promise<void> {
    const storage = await this.requireStorage();
    const pendingCount = await storage.countOutbox();
    const lastStr = await storage.getMeta('lastSyncedAt');
    this.onStateChange?.({
      status: navigator.onLine ? 'idle' : 'offline',
      pendingCount,
      lastSyncedAt: lastStr ? Number(lastStr) : null,
    });
  }

  scheduleSync(delayMs = 1800): void {
    if (!this.isAuthenticated) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.syncNow();
    }, delayMs);
  }

  scheduleResumeSync(cooldownMs = 15_000): void {
    if (!this.isAuthenticated) return;
    if (Date.now() - this.lastCompletedSyncAt < cooldownMs) return;
    void this.syncNow(true);
  }

  async flushSyncNow(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (!this.isAuthenticated) return;
    await this.syncNow(true);
  }

  async syncNow(isAuthenticated?: boolean): Promise<void> {
    if (isAuthenticated !== undefined) {
      this.isAuthenticated = isAuthenticated;
    }
    if (!this.isAuthenticated) return;
    if (this.isSyncing) {
      this.resyncQueued = true;
      return;
    }
    const storage = await this.requireStorage();
    const pendingCount = await storage.countOutbox();

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const lastStr = await storage.getMeta('lastSyncedAt');
      this.onStateChange?.({
        status: 'offline',
        pendingCount,
        lastSyncedAt: lastStr ? Number(lastStr) : null,
      });
      return;
    }

    this.isSyncing = true;
    const lastStr = await storage.getMeta('lastSyncedAt');
    this.onStateChange?.({
      status: 'syncing',
      pendingCount,
      lastSyncedAt: lastStr ? Number(lastStr) : null,
    });

    try {
      // 1. Push pending outbox in batches of 50
      while (true) {
        if (!this.isAuthenticated) return;
        const batch = await storage.getOutbox(50);
        if (batch.length === 0) break;
        const pushRes = await pushSyncApi({
          deviceId: this.deviceId,
          mutations: batch,
        });
        if (!this.isAuthenticated) return;
        await storage.removeOutbox(pushRes.ackedIds);
        for (const cf of pushRes.conflicts) {
          await storage.upsertConflict(cf);
        }
      }

      // 2. Pull remote changes incrementally using server_seq cursor
      let cursor = Number((await storage.getMeta('pullCursor')) ?? '0');
      let hasMore = true;
      let pulledReminders = false;
      let didReset = false;

      while (hasMore) {
        if (!this.isAuthenticated) return;
        const pullRes = await pullSyncApi(cursor, 200);
        if (!this.isAuthenticated) return;

        if (pullRes.resetRequired && !didReset) {
          didReset = true;
          const pendingOutbox = await storage.getOutbox(1000);
          const keepJournalIds = pendingOutbox
            .filter((m) => m.entityType === 'journal')
            .map((m) => m.payload.id);
          const keepReminderIds = pendingOutbox
            .filter((m) => m.entityType === 'reminder')
            .map((m) => m.payload.id);
          await storage.clearSyncedDataExcept(keepJournalIds, keepReminderIds);
          cursor = 0;
          await storage.setMeta('pullCursor', '0');
          continue;
        }

        if (pullRes.journalEntries.length > 0) {
          const remoteIds = pullRes.journalEntries.map((r) => r.id);
          const localRows = await storage.getJournalsByIds(remoteIds);
          const localMap = new Map(localRows.map((row) => [row.id, row]));
          const toUpsert: JournalEntry[] = [];
          for (const remote of pullRes.journalEntries) {
            receiveHlc(this.hlcState, remote.updatedHlc);
            const local = localMap.get(remote.id) ?? null;
            const merged = mergeJournalEntry(local, { ...remote }, remote.userId);
            const nextRow = { ...merged.merged, serverSeq: remote.serverSeq };
            localMap.set(remote.id, nextRow);
            toUpsert.push(nextRow);
          }
          await storage.upsertJournalsBatch(toUpsert);
        }

        if (pullRes.reminders.length > 0) {
          pulledReminders = true;
          const remoteIds = pullRes.reminders.map((r) => r.id);
          const localRows = await storage.getRemindersByIds(remoteIds);
          const localMap = new Map(localRows.map((row) => [row.id, row]));
          const toUpsert: Reminder[] = [];
          for (const remote of pullRes.reminders) {
            receiveHlc(this.hlcState, remote.updatedHlc);
            const local = localMap.get(remote.id) ?? null;
            const merged = mergeReminder(local, { ...remote }, remote.userId);
            const nextRow = { ...merged.merged, serverSeq: remote.serverSeq };
            localMap.set(remote.id, nextRow);
            toUpsert.push(nextRow);
          }
          await storage.upsertRemindersBatch(toUpsert);
        }

        for (const cf of pullRes.conflictSnapshots) {
          await storage.upsertConflict(cf);
        }
        cursor = pullRes.nextCursor;
        hasMore = pullRes.hasMore;
        await storage.setMeta('pullCursor', String(cursor));
      }

      if (!this.isAuthenticated) return;
      await storage.setMeta('hlcWallMs', String(this.hlcState.wallMs));
      const now = Date.now();
      await storage.setMeta('lastSyncedAt', String(now));

      if (pulledReminders && Capacitor.isNativePlatform()) {
        // Non-blocking: reschedule Android alarms in the background without stalling sync completion
        void storage
          .getUpcomingActiveReminders()
          .then((upcoming) => callRescheduleNative(upcoming))
          .catch(() => {});
      }

      const remaining = await storage.countOutbox();
      this.lastCompletedSyncAt = now;
      this.onStateChange?.({ status: 'idle', pendingCount: remaining, lastSyncedAt: now });
      this.onDataUpdated?.({ pulledReminders });
    } catch (err) {
      const remaining = await storage.countOutbox();
      if (err instanceof SessionExpiredError) {
        this.onStateChange?.({
          status: 'idle',
          pendingCount: remaining,
          lastSyncedAt: lastStr ? Number(lastStr) : null,
        });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Gagal sinkronisasi';
      this.onStateChange?.({
        status: 'error',
        pendingCount: remaining,
        lastSyncedAt: lastStr ? Number(lastStr) : null,
        error: msg,
      });
    } finally {
      this.isSyncing = false;
      if (
        this.resyncQueued &&
        this.isAuthenticated &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        this.resyncQueued = false;
        void this.syncNow(true);
      }
    }
  }
}

export const syncEngine = new SyncEngine();

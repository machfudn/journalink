import type { ConflictSnapshot, JournalEntry, OutboxMutation, Reminder } from '@journalink/shared';

export interface StorageAdapter {
  init(): Promise<void>;

  // Meta key-value (cursor, deviceId, hlc, theme, pinHash)
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;

  // Journal entries
  getJournalByDate(localDate: string): Promise<JournalEntry | null>;
  getJournalsByIds(ids: string[]): Promise<JournalEntry[]>;
  getJournalsInRange(startDate: string, endDate: string): Promise<JournalEntry[]>;
  getJournalDatesInRange(startDate: string, endDate: string): Promise<string[]>;
  getAllActiveJournals(): Promise<JournalEntry[]>;
  upsertJournal(entry: JournalEntry): Promise<void>;
  upsertJournalsBatch(entries: JournalEntry[]): Promise<void>;

  // Reminders
  getRemindersByDate(localDate: string): Promise<Reminder[]>;
  getRemindersByIds(ids: string[]): Promise<Reminder[]>;
  getRemindersInRange(startDate: string, endDate: string): Promise<Reminder[]>;
  getReminderCountsInRange(startDate: string, endDate: string): Promise<Record<string, number>>;
  getAllActiveReminders(): Promise<Reminder[]>;
  getUpcomingActiveReminders(): Promise<Reminder[]>;
  upsertReminder(reminder: Reminder): Promise<void>;
  upsertRemindersBatch(reminders: Reminder[]): Promise<void>;

  // Lightweight local counts (no full body payloads)
  getLocalDataCounts(): Promise<{ journalCount: number; reminderCount: number; pendingCount: number }>;

  // Conflict snapshots
  getUnresolvedConflicts(): Promise<ConflictSnapshot[]>;
  upsertConflict(snapshot: ConflictSnapshot): Promise<void>;
  markConflictResolved(id: string, resolvedAt: number): Promise<void>;

  // Outbox queue
  enqueueOutbox(mutation: OutboxMutation): Promise<void>;
  getOutbox(limit?: number): Promise<OutboxMutation[]>;
  removeOutbox(mutationIds: string[]): Promise<void>;
  countOutbox(): Promise<number>;

  // Clear synced journals/reminders while keeping IDs with pending outbox mutations
  clearSyncedDataExcept(keepJournalIds: string[], keepReminderIds: string[]): Promise<void>;

  // Full clear on logout (optional)
  clearUserData(): Promise<void>;
}

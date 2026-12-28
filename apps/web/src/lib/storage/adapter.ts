import type { ConflictSnapshot, JournalEntry, OutboxMutation, Reminder } from '@journalink/shared';

export interface StorageAdapter {
  init(): Promise<void>;

  // Meta key-value (cursor, deviceId, hlc, theme, pinHash)
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;

  // Journal entries
  getJournalByDate(localDate: string): Promise<JournalEntry | null>;
  getJournalsInRange(startDate: string, endDate: string): Promise<JournalEntry[]>;
  getAllActiveJournals(): Promise<JournalEntry[]>;
  upsertJournal(entry: JournalEntry): Promise<void>;

  // Reminders
  getRemindersByDate(localDate: string): Promise<Reminder[]>;
  getRemindersInRange(startDate: string, endDate: string): Promise<Reminder[]>;
  getAllActiveReminders(): Promise<Reminder[]>;
  getUpcomingActiveReminders(): Promise<Reminder[]>;
  upsertReminder(reminder: Reminder): Promise<void>;

  // Conflict snapshots
  getUnresolvedConflicts(): Promise<ConflictSnapshot[]>;
  upsertConflict(snapshot: ConflictSnapshot): Promise<void>;
  markConflictResolved(id: string, resolvedAt: number): Promise<void>;

  // Outbox queue
  enqueueOutbox(mutation: OutboxMutation): Promise<void>;
  getOutbox(limit?: number): Promise<OutboxMutation[]>;
  removeOutbox(mutationIds: string[]): Promise<void>;
  countOutbox(): Promise<number>;

  // Full clear on logout (optional)
  clearUserData(): Promise<void>;
}

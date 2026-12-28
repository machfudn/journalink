export type Mood = 'calm' | 'happy' | 'focused' | 'tired' | 'stressed' | 'grateful';

export type EntityType = 'journal' | 'reminder';

export interface JournalEntry {
  id: string;
  userId: string;
  localDate: string; // YYYY-MM-DD
  title: string;
  titleHlc: string;
  body: string;
  bodyHlc: string;
  mood: Mood | null;
  moodHlc: string;
  tags: string[];
  tagsHlc: string;
  deletedAt: number | null;
  deletedHlc: string;
  updatedHlc: string;
  serverSeq: number;
  createdAt: number;
}

export interface Reminder {
  id: string;
  userId: string;
  localDate: string; // YYYY-MM-DD
  localDateHlc: string;
  dueTime: string; // HH:mm
  dueTimeHlc: string;
  title: string;
  titleHlc: string;
  notes: string;
  notesHlc: string;
  completedAt: number | null;
  completedHlc: string;
  deletedAt: number | null;
  deletedHlc: string;
  updatedHlc: string;
  serverSeq: number;
  createdAt: number;
}

export interface ConflictSnapshot {
  id: string;
  userId: string;
  entityType: 'journal';
  entityId: string;
  localDate: string;
  losingTitle: string;
  losingBody: string;
  losingHlc: string;
  winningHlc: string;
  resolvedAt: number | null;
  serverSeq: number;
  createdAt: number;
}

export interface JournalMutationPayload {
  id: string;
  localDate: string;
  title: string;
  titleHlc: string;
  body: string;
  bodyHlc: string;
  mood: Mood | null;
  moodHlc: string;
  tags: string[];
  tagsHlc: string;
  deletedAt: number | null;
  deletedHlc: string;
  updatedHlc: string;
  baseHlc?: string | null;
  createdAt: number;
}

export interface ReminderMutationPayload {
  id: string;
  localDate: string;
  localDateHlc: string;
  dueTime: string;
  dueTimeHlc: string;
  title: string;
  titleHlc: string;
  notes: string;
  notesHlc: string;
  completedAt: number | null;
  completedHlc: string;
  deletedAt: number | null;
  deletedHlc: string;
  updatedHlc: string;
  createdAt: number;
}

export type OutboxMutation =
  | {
      mutationId: string;
      entityType: 'journal';
      payload: JournalMutationPayload;
      createdAt: number;
    }
  | {
      mutationId: string;
      entityType: 'reminder';
      payload: ReminderMutationPayload;
      createdAt: number;
    };

export interface SyncPushRequest {
  deviceId: string;
  mutations: OutboxMutation[];
}

export interface SyncPushResponse {
  ackedIds: string[];
  conflicts: ConflictSnapshot[];
  serverSeq: number;
}

export interface SyncPullResponse {
  journalEntries: JournalEntry[];
  reminders: Reminder[];
  conflictSnapshots: ConflictSnapshot[];
  nextCursor: number;
  hasMore: boolean;
  resetRequired?: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: number;
}

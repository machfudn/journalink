import { compareHlc, maxHlc, parseHlc } from './hlc.js';
import type {
  ConflictSnapshot,
  JournalEntry,
  JournalMutationPayload,
  Reminder,
  ReminderMutationPayload,
} from './types.js';

export interface JournalMergeResult {
  merged: JournalEntry;
  conflictSnapshot: Omit<ConflictSnapshot, 'serverSeq'> | null;
  changed: boolean;
}

export interface ReminderMergeResult {
  merged: Reminder;
  changed: boolean;
}

function deterministicSnapshotId(entityId: string, losingHlc: string, winningHlc: string): string {
  return `cf_${entityId}_${losingHlc}_${winningHlc}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
}

/**
 * Field-level LWW merge for JournalEntry.
 * Creates a ConflictSnapshot if two different devices concurrently modify
 * title or body with different text so no journal content is ever silently lost.
 */
export function mergeJournalEntry(
  existing: JournalEntry | null,
  incoming: JournalMutationPayload,
  userId: string,
  nowMs = Date.now(),
): JournalMergeResult {
  if (!existing) {
    const isDeleted = incoming.deletedAt !== null;
    return {
      merged: {
        id: incoming.id,
        userId,
        localDate: incoming.localDate,
        title: isDeleted ? '' : incoming.title,
        titleHlc: incoming.titleHlc,
        body: isDeleted ? '' : incoming.body,
        bodyHlc: incoming.bodyHlc,
        mood: isDeleted ? null : incoming.mood,
        moodHlc: incoming.moodHlc,
        tags: isDeleted ? [] : incoming.tags,
        tagsHlc: incoming.tagsHlc,
        deletedAt: incoming.deletedAt,
        deletedHlc: incoming.deletedHlc,
        updatedHlc: incoming.updatedHlc,
        serverSeq: 0,
        createdAt: incoming.createdAt || nowMs,
      },
      conflictSnapshot: null,
      changed: true,
    };
  }

  let changed = false;
  let title = existing.title;
  let titleHlc = existing.titleHlc;
  let body = existing.body;
  let bodyHlc = existing.bodyHlc;
  let mood = existing.mood;
  let moodHlc = existing.moodHlc;
  let tags = existing.tags;
  let tagsHlc = existing.tagsHlc;
  let deletedAt = existing.deletedAt;
  let deletedHlc = existing.deletedHlc;

  // Detect concurrent text edits from different devices
  const existingDevice = parseHlc(existing.bodyHlc || existing.titleHlc).deviceId;
  const incomingDevice = parseHlc(incoming.bodyHlc || incoming.titleHlc).deviceId;
  const differentDevice = Boolean(existingDevice && incomingDevice && existingDevice !== incomingDevice);
  const textDiffers = existing.body !== incoming.body || existing.title !== incoming.title;

  const baseHlc = incoming.baseHlc ?? null;
  const existingAheadOfBase = baseHlc
    ? compareHlc(existing.bodyHlc, baseHlc) > 0 || compareHlc(existing.titleHlc, baseHlc) > 0
    : true;
  const isConcurrentTextConflict =
    differentDevice && textDiffers && existingAheadOfBase && !existing.deletedAt && !incoming.deletedAt;

  let conflictSnapshot: Omit<ConflictSnapshot, 'serverSeq'> | null = null;

  if (isConcurrentTextConflict) {
    const existingTextHlc = maxHlc(existing.bodyHlc, existing.titleHlc);
    const incomingTextHlc = maxHlc(incoming.bodyHlc, incoming.titleHlc);
    const incomingWins = compareHlc(incomingTextHlc, existingTextHlc) > 0;
    const losingTitle = incomingWins ? existing.title : incoming.title;
    const losingBody = incomingWins ? existing.body : incoming.body;
    const losingHlc = incomingWins ? existingTextHlc : incomingTextHlc;
    const winningHlc = incomingWins ? incomingTextHlc : existingTextHlc;

    // Only snapshot if the losing version actually has content
    if (losingTitle.trim().length > 0 || losingBody.trim().length > 0) {
      conflictSnapshot = {
        id: deterministicSnapshotId(existing.id, losingHlc, winningHlc),
        userId,
        entityType: 'journal',
        entityId: existing.id,
        localDate: existing.localDate,
        losingTitle,
        losingBody,
        losingHlc,
        winningHlc,
        resolvedAt: null,
        createdAt: nowMs,
      };
    }
  }

  if (compareHlc(incoming.titleHlc, existing.titleHlc) > 0) {
    title = incoming.title;
    titleHlc = incoming.titleHlc;
    changed = true;
  }
  if (compareHlc(incoming.bodyHlc, existing.bodyHlc) > 0) {
    body = incoming.body;
    bodyHlc = incoming.bodyHlc;
    changed = true;
  }
  if (compareHlc(incoming.moodHlc, existing.moodHlc) > 0) {
    mood = incoming.mood;
    moodHlc = incoming.moodHlc;
    changed = true;
  }
  if (compareHlc(incoming.tagsHlc, existing.tagsHlc) > 0) {
    tags = incoming.tags;
    tagsHlc = incoming.tagsHlc;
    changed = true;
  }
  if (compareHlc(incoming.deletedHlc, existing.deletedHlc) > 0) {
    deletedAt = incoming.deletedAt;
    deletedHlc = incoming.deletedHlc;
    changed = true;
  }

  const updatedHlc = maxHlc(existing.updatedHlc, incoming.updatedHlc);
  if (compareHlc(updatedHlc, existing.updatedHlc) > 0) {
    changed = true;
  }

  // Immediate payload scrubbing for tombstones (keep HLCs intact for LWW ordering)
  if (deletedAt !== null) {
    if (title !== '' || body !== '' || mood !== null || tags.length > 0) {
      changed = true;
    }
    title = '';
    body = '';
    mood = null;
    tags = [];
  }

  return {
    merged: {
      ...existing,
      title,
      titleHlc,
      body,
      bodyHlc,
      mood,
      moodHlc,
      tags,
      tagsHlc,
      deletedAt,
      deletedHlc,
      updatedHlc,
    },
    conflictSnapshot,
    changed,
  };
}

/**
 * Field-level LWW merge for Reminder.
 */
export function mergeReminder(
  existing: Reminder | null,
  incoming: ReminderMutationPayload,
  userId: string,
  nowMs = Date.now(),
): ReminderMergeResult {
  if (!existing) {
    const isDeleted = incoming.deletedAt !== null;
    return {
      merged: {
        id: incoming.id,
        userId,
        localDate: incoming.localDate,
        localDateHlc: incoming.localDateHlc,
        dueTime: incoming.dueTime,
        dueTimeHlc: incoming.dueTimeHlc,
        title: isDeleted ? '' : incoming.title,
        titleHlc: incoming.titleHlc,
        notes: isDeleted ? '' : incoming.notes,
        notesHlc: incoming.notesHlc,
        completedAt: incoming.completedAt,
        completedHlc: incoming.completedHlc,
        deletedAt: incoming.deletedAt,
        deletedHlc: incoming.deletedHlc,
        updatedHlc: incoming.updatedHlc,
        serverSeq: 0,
        createdAt: incoming.createdAt || nowMs,
      },
      changed: true,
    };
  }

  let changed = false;
  let localDate = existing.localDate;
  let localDateHlc = existing.localDateHlc;
  let dueTime = existing.dueTime;
  let dueTimeHlc = existing.dueTimeHlc;
  let title = existing.title;
  let titleHlc = existing.titleHlc;
  let notes = existing.notes;
  let notesHlc = existing.notesHlc;
  let completedAt = existing.completedAt;
  let completedHlc = existing.completedHlc;
  let deletedAt = existing.deletedAt;
  let deletedHlc = existing.deletedHlc;

  if (compareHlc(incoming.localDateHlc, existing.localDateHlc) > 0) {
    localDate = incoming.localDate;
    localDateHlc = incoming.localDateHlc;
    changed = true;
  }
  if (compareHlc(incoming.dueTimeHlc, existing.dueTimeHlc) > 0) {
    dueTime = incoming.dueTime;
    dueTimeHlc = incoming.dueTimeHlc;
    changed = true;
  }
  if (compareHlc(incoming.titleHlc, existing.titleHlc) > 0) {
    title = incoming.title;
    titleHlc = incoming.titleHlc;
    changed = true;
  }
  if (compareHlc(incoming.notesHlc, existing.notesHlc) > 0) {
    notes = incoming.notes;
    notesHlc = incoming.notesHlc;
    changed = true;
  }
  if (compareHlc(incoming.completedHlc, existing.completedHlc) > 0) {
    completedAt = incoming.completedAt;
    completedHlc = incoming.completedHlc;
    changed = true;
  }
  if (compareHlc(incoming.deletedHlc, existing.deletedHlc) > 0) {
    deletedAt = incoming.deletedAt;
    deletedHlc = incoming.deletedHlc;
    changed = true;
  }

  const updatedHlc = maxHlc(existing.updatedHlc, incoming.updatedHlc);
  if (compareHlc(updatedHlc, existing.updatedHlc) > 0) {
    changed = true;
  }

  // Immediate payload scrubbing for tombstones (keep HLCs intact for LWW ordering)
  if (deletedAt !== null) {
    if (title !== '' || notes !== '') {
      changed = true;
    }
    title = '';
    notes = '';
  }

  return {
    merged: {
      ...existing,
      localDate,
      localDateHlc,
      dueTime,
      dueTimeHlc,
      title,
      titleHlc,
      notes,
      notesHlc,
      completedAt,
      completedHlc,
      deletedAt,
      deletedHlc,
      updatedHlc,
    },
    changed,
  };
}

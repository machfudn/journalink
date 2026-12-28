import { describe, expect, it } from 'vitest';
import {
  compareHlc,
  createHlc,
  mergeJournalEntry,
  mergeReminder,
  nextHlc,
  receiveHlc,
} from '../src/index.js';
import type { JournalEntry, JournalMutationPayload, ReminderMutationPayload } from '../src/index.js';

describe('HLC', () => {
  it('generates strictly monotonic timestamps for the same device', () => {
    const state = createHlc('web01');
    const a = nextHlc(state, 1700000000000);
    const b = nextHlc(state, 1700000000000);
    const c = nextHlc(state, 1699999999000); // clock went backwards
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, c)).toBe(-1);
  });

  it('advances local clock when receiving a remote HLC in the future', () => {
    const local = createHlc('devA', 1000);
    const remote = createHlc('devB', 5000);
    const remoteTs = nextHlc(remote, 5000);
    receiveHlc(local, remoteTs, 1500);
    const nextLocal = nextHlc(local, 1500);
    expect(compareHlc(remoteTs, nextLocal)).toBe(-1);
  });
});

describe('mergeJournalEntry', () => {
  const baseEntry: JournalEntry = {
    id: 'j1',
    userId: 'u1',
    localDate: '2026-12-28',
    title: 'Judul Awal',
    titleHlc: '1700000001000-0000-web01',
    body: 'Catatan dari web saat offline.',
    bodyHlc: '1700000002000-0000-web01',
    mood: 'calm',
    moodHlc: '1700000001000-0000-web01',
    tags: ['kerja'],
    tagsHlc: '1700000001000-0000-web01',
    deletedAt: null,
    deletedHlc: '',
    updatedHlc: '1700000002000-0000-web01',
    serverSeq: 1,
    createdAt: 1700000000000,
  };

  it('merges non-conflicting fields per-field using LWW', () => {
    const incoming: JournalMutationPayload = {
      id: 'j1',
      localDate: '2026-12-28',
      title: 'Judul Awal',
      titleHlc: '1700000001000-0000-web01',
      body: 'Catatan dari web saat offline.',
      bodyHlc: '1700000002000-web01',
      mood: 'happy',
      moodHlc: '1700000003000-0000-mob01', // newer mood from mobile
      tags: ['kerja', 'selesai'],
      tagsHlc: '1700000003000-0000-mob01', // newer tags from mobile
      deletedAt: null,
      deletedHlc: '',
      updatedHlc: '1700000003000-0000-mob01',
      baseHlc: '1700000002000-0000-web01',
      createdAt: 1700000000000,
    };

    const result = mergeJournalEntry(baseEntry, incoming, 'u1', 1700000004000);
    expect(result.changed).toBe(true);
    expect(result.merged.mood).toBe('happy');
    expect(result.merged.tags).toEqual(['kerja', 'selesai']);
    expect(result.merged.body).toBe('Catatan dari web saat offline.');
    expect(result.conflictSnapshot).toBeNull();
  });

  it('creates a conflict snapshot when two devices edit body concurrently', () => {
    const incoming: JournalMutationPayload = {
      id: 'j1',
      localDate: '2026-12-28',
      title: 'Judul Mobile',
      titleHlc: '1700000003000-0000-mob01',
      body: 'Catatan berbeda dari mobile saat offline.',
      bodyHlc: '1700000003000-0000-mob01',
      mood: 'calm',
      moodHlc: '1700000001000-0000-web01',
      tags: ['kerja'],
      tagsHlc: '1700000001000-0000-web01',
      deletedAt: null,
      deletedHlc: '',
      updatedHlc: '1700000003000-0000-mob01',
      baseHlc: '1700000000500-0000-web01', // older base => concurrent conflict
      createdAt: 1700000000000,
    };

    const result = mergeJournalEntry(baseEntry, incoming, 'u1', 1700000004000);
    expect(result.merged.body).toBe('Catatan berbeda dari mobile saat offline.');
    expect(result.conflictSnapshot).not.toBeNull();
    expect(result.conflictSnapshot?.losingBody).toBe('Catatan dari web saat offline.');
    expect(result.conflictSnapshot?.losingTitle).toBe('Judul Awal');
  });

  it('preserves soft delete tombstone and scrubs payload when incoming delete HLC is newer', () => {
    const incoming: JournalMutationPayload = {
      ...baseEntry,
      deletedAt: 1700000005000,
      deletedHlc: '1700000005000-0000-mob01',
      updatedHlc: '1700000005000-0000-mob01',
      baseHlc: baseEntry.updatedHlc,
    };

    const result = mergeJournalEntry(baseEntry, incoming, 'u1', 1700000005000);
    expect(result.merged.deletedAt).toBe(1700000005000);
    expect(result.merged.title).toBe('');
    expect(result.merged.body).toBe('');
    expect(result.merged.mood).toBeNull();
    expect(result.merged.tags).toEqual([]);
    expect(result.merged.titleHlc).toBe(baseEntry.titleHlc);
    expect(result.merged.bodyHlc).toBe(baseEntry.bodyHlc);
    expect(result.conflictSnapshot).toBeNull();
  });

  it('scrubs payload immediately when inserting a new deleted journal tombstone', () => {
    const incoming: JournalMutationPayload = {
      ...baseEntry,
      id: 'j_deleted_new',
      deletedAt: 1700000005000,
      deletedHlc: '1700000005000-0000-mob01',
      updatedHlc: '1700000005000-0000-mob01',
    };

    const result = mergeJournalEntry(null, incoming, 'u1', 1700000005000);
    expect(result.merged.deletedAt).toBe(1700000005000);
    expect(result.merged.title).toBe('');
    expect(result.merged.body).toBe('');
    expect(result.merged.mood).toBeNull();
    expect(result.merged.tags).toEqual([]);
  });
});

describe('mergeReminder', () => {
  it('keeps newer dueTime and completion state independently', () => {
    const first: ReminderMutationPayload = {
      id: 'r1',
      localDate: '2026-12-28',
      localDateHlc: '1700000001000-0000-web01',
      dueTime: '09:00',
      dueTimeHlc: '1700000001000-0000-web01',
      title: 'Bayar listrik',
      titleHlc: '1700000001000-0000-web01',
      notes: '',
      notesHlc: '1700000001000-0000-web01',
      completedAt: null,
      completedHlc: '',
      deletedAt: null,
      deletedHlc: '',
      updatedHlc: '1700000001000-0000-web01',
      createdAt: 1700000001000,
    };
    const created = mergeReminder(null, first, 'u1', 1700000001000).merged;

    const second: ReminderMutationPayload = {
      ...first,
      dueTime: '14:30',
      dueTimeHlc: '1700000002000-0000-mob01',
      completedAt: 1700000002000,
      completedHlc: '1700000002000-0000-mob01',
      updatedHlc: '1700000002000-0000-mob01',
    };
    const merged = mergeReminder(created, second, 'u1', 1700000002000);
    expect(merged.changed).toBe(true);
    expect(merged.merged.dueTime).toBe('14:30');
    expect(merged.merged.completedAt).toBe(1700000002000);
  });

  it('scrubs reminder title and notes immediately when soft-deleted', () => {
    const existing = mergeReminder(
      null,
      {
        id: 'r2',
        localDate: '2026-12-28',
        localDateHlc: '1700000001000-0000-web01',
        dueTime: '10:00',
        dueTimeHlc: '1700000001000-0000-web01',
        title: 'Meeting rahasia',
        titleHlc: '1700000001000-0000-web01',
        notes: 'Detail penting',
        notesHlc: '1700000001000-0000-web01',
        completedAt: null,
        completedHlc: '',
        deletedAt: null,
        deletedHlc: '',
        updatedHlc: '1700000001000-0000-web01',
        createdAt: 1700000001000,
      },
      'u1',
      1700000001000,
    ).merged;

    const deleted = mergeReminder(
      existing,
      {
        ...existing,
        deletedAt: 1700000005000,
        deletedHlc: '1700000005000-0000-mob01',
        updatedHlc: '1700000005000-0000-mob01',
      },
      'u1',
      1700000005000,
    );

    expect(deleted.changed).toBe(true);
    expect(deleted.merged.deletedAt).toBe(1700000005000);
    expect(deleted.merged.title).toBe('');
    expect(deleted.merged.notes).toBe('');
    expect(deleted.merged.titleHlc).toBe(existing.titleHlc);
  });
});

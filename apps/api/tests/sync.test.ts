import { describe, expect, it } from 'vitest';
import { computePullNextCursor } from '../src/routes/sync.js';

describe('computePullNextCursor', () => {
  it('does not skip rows when one table is saturated and another has higher server_seq', () => {
    const journals = Array.from({ length: 200 }, (_, i) => i + 1); // 1..200 (saturated)
    const reminders = [500]; // unsaturated, higher seq
    const conflicts: number[] = [];

    const res = computePullNextCursor(0, 200, journals, reminders, conflicts);
    expect(res.hasMore).toBe(true);
    expect(res.nextCursor).toBe(200);
  });

  it('uses the minimum max seq across multiple saturated tables', () => {
    const journals = [10, 20, 30]; // saturated at 30
    const reminders = [15, 25, 40]; // saturated at 40
    const conflicts = [99]; // unsaturated

    const res = computePullNextCursor(0, 3, journals, reminders, conflicts);
    expect(res.hasMore).toBe(true);
    expect(res.nextCursor).toBe(30);
  });

  it('advances to the global max seq when no table is saturated', () => {
    const res = computePullNextCursor(10, 200, [11, 25], [12, 42], [19]);
    expect(res.hasMore).toBe(false);
    expect(res.nextCursor).toBe(42);
  });

  it('keeps cursor unchanged when all tables are empty', () => {
    const res = computePullNextCursor(55, 200, [], [], []);
    expect(res.hasMore).toBe(false);
    expect(res.nextCursor).toBe(55);
  });
});

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Reminder } from '@journalink/shared';
import { formatTime } from '../date.js';

function hashIdToInt(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 2_000_000_000 || 1;
}

function reminderToDate(reminder: Reminder): Date | null {
  const parts = reminder.localDate.split('-').map(Number);
  const timeParts = reminder.dueTime.split(':').map(Number);
  const [y, m, d] = parts;
  const [hh, mm] = timeParts;
  if (!y || !m || !d || hh == null || mm == null) return null;
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

let lastScheduledFingerprint = '';

export async function rescheduleNativeReminders(reminders: Reminder[]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const now = Date.now();
    const toSchedule = reminders
      .map((r) => ({ reminder: r, at: reminderToDate(r) }))
      .filter((x): x is { reminder: Reminder; at: Date } => x.at !== null && x.at.getTime() > now + 5000)
      .slice(0, 60);

    const fingerprint = toSchedule
      .map(({ reminder, at }) => `${reminder.id}|${at.getTime()}|${reminder.title}|${reminder.notes}`)
      .join('\n');
    if (fingerprint === lastScheduledFingerprint) return;

    let perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'prompt') {
      perm = await LocalNotifications.requestPermissions();
    }
    if (perm.display !== 'granted') return;

    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
    }

    if (toSchedule.length > 0) {
      await LocalNotifications.schedule({
        notifications: toSchedule.map(({ reminder, at }) => ({
          id: hashIdToInt(reminder.id),
          title: reminder.title,
          body: reminder.notes || `Pengingat Journalink (${formatTime(reminder.dueTime)})`,
          schedule: { at, allowWhileIdle: true },
          extra: { reminderId: reminder.id, localDate: reminder.localDate },
        })),
      });
    }
    lastScheduledFingerprint = fingerprint;
  } catch (err) {
    console.warn('[notify] Gagal menjadwalkan notifikasi lokal:', err);
  }
}

export async function cancelAllNativeReminders(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    lastScheduledFingerprint = '';
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
    }
  } catch (err) {
    console.warn('[notify] Gagal membatalkan notifikasi lokal:', err);
  }
}

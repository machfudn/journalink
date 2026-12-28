import { Capacitor } from '@capacitor/core';
import type { Reminder } from '@journalink/shared';
import { formatTime } from '../date.js';

const firedIds = new Set<string>();

export function resetFiredWebReminders(): void {
  firedIds.clear();
}

export async function requestWebNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (Capacitor.isNativePlatform() || typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export function checkDueWebReminders(
  reminders: Reminder[],
  onDue: (reminder: Reminder) => void,
): void {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  for (const r of reminders) {
    if (r.deletedAt || r.completedAt) continue;
    const key = `${r.id}:${r.localDate}:${r.dueTime}`;
    if (r.localDate === today && r.dueTime === currentTime && !firedIds.has(key)) {
      firedIds.add(key);
      onDue(r);
      if (
        !Capacitor.isNativePlatform() &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        new Notification(r.title, {
          body: r.notes || `Pengingat pukul ${formatTime(r.dueTime)}`,
        });
      }
    }
  }
}

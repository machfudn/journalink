export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const DAY_NAMES_SHORT_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export function toLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayStr(): string {
  return toLocalDateStr(new Date());
}

export function parseLocalDate(dateStr: string): Date {
  const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(dateStr: string, delta: number): string {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + delta);
  return toLocalDateStr(dt);
}

export function formatLongDateId(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

/**
 * Formats an internal ISO local date (YYYY-MM-DD) for display (DD-MM-YYYY).
 */
export function formatDisplayDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const [y, m, d] = parts;
  return `${d}-${m}-${y}`;
}

export function getSystemLocale(): string {
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return Intl.DateTimeFormat().resolvedOptions().locale;
}

export function uses12HourClock(locale = getSystemLocale()): boolean {
  const dtf = new Intl.DateTimeFormat(locale, { hour: 'numeric' });
  const hourCycle = dtf.resolvedOptions().hourCycle;
  if (hourCycle === 'h11' || hourCycle === 'h12') return true;
  if (hourCycle === 'h23' || hourCycle === 'h24') return false;
  return dtf.formatToParts(new Date(2026, 0, 1, 13, 0)).some((p) => p.type === 'dayPeriod');
}

export function formatTime(time24: string, locale = getSystemLocale()): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time24.trim());
  if (!match) return time24;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return time24;
  if (!uses12HourClock(locale)) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(2026, 0, 1, h, m));
}

export function formatDateTime(
  timestamp: number | string | Date,
  locale = getSystemLocale(),
): string {
  const dt = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'short',
    timeStyle: 'short',
    hour12: uses12HourClock(locale),
  }).format(dt);
}

export interface CalendarCell {
  dateStr: string;
  day: number;
  inCurrentMonth: boolean;
}

export function buildMonthCells(year: number, monthIndex: number): CalendarCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(year, monthIndex, 1 - startOffset + i);
    cells.push({
      dateStr: toLocalDateStr(dt),
      day: dt.getDate(),
      inCurrentMonth: dt.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function buildWeekCells(anchorDateStr: string): CalendarCell[] {
  const dt = parseLocalDate(anchorDateStr);
  const mondayOffset = (dt.getDay() + 6) % 7;
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - mondayOffset + i);
    cells.push({
      dateStr: toLocalDateStr(d),
      day: d.getDate(),
      inCurrentMonth: true,
    });
  }
  return cells;
}

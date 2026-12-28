import type { JournalEntry, Mood, Reminder } from '@journalink/shared';
import { MONTH_NAMES_ID, formatLongDateId, parseLocalDate } from './date.js';
import { stripMarkdown } from './markdown.js';
import { MOOD_OPTIONS } from './moods.js';

export const MONTH_NAMES_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const MONTH_ALIASES: Record<string, number> = {
  januari: 0,
  january: 0,
  jan: 0,
  februari: 1,
  february: 1,
  feb: 1,
  maret: 2,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  mei: 4,
  may: 4,
  juni: 5,
  june: 5,
  jun: 5,
  juli: 6,
  july: 6,
  jul: 6,
  agustus: 7,
  august: 7,
  agu: 7,
  agt: 7,
  aug: 7,
  september: 8,
  sept: 8,
  sep: 8,
  oktober: 9,
  october: 9,
  okt: 9,
  oct: 9,
  november: 10,
  nov: 10,
  desember: 11,
  december: 11,
  des: 11,
  dec: 11,
};

const MOOD_ALIASES: Record<string, Mood> = {
  calm: 'calm',
  tenang: 'calm',
  happy: 'happy',
  senang: 'happy',
  bahagia: 'happy',
  focused: 'focused',
  fokus: 'focused',
  grateful: 'grateful',
  bersyukur: 'grateful',
  syukur: 'grateful',
  tired: 'tired',
  lelah: 'tired',
  capek: 'tired',
  stressed: 'stressed',
  penat: 'stressed',
  stres: 'stressed',
  stress: 'stressed',
};

export type SearchTypeFilter = 'all' | 'journal' | 'reminder';

export interface SearchFilters {
  type: SearchTypeFilter;
  mood: Mood | null;
  tag: string | null;
  month: number | null; // 0-11
  year: number | null;
}

export interface ParsedQuery {
  tags: string[];
  moods: Mood[];
  month: number | null;
  year: number | null;
  day: number | null;
  exactDate: string | null;
  typeHint: SearchTypeFilter | null;
  completedHint: boolean | null;
  textTerms: string[];
}

export interface SearchResultItem {
  id: string;
  type: 'journal' | 'reminder';
  localDate: string;
  title: string;
  snippet: string;
  mood: Mood | null;
  tags: string[];
  dueTime: string | null;
  completedAt: number | null;
  updatedKey: number;
  score: number;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface MonthActivity {
  hasJournal: boolean;
  reminderCount: number;
}

export interface ActivityIndex {
  byYearMonth: Record<string, MonthActivity>;
  byYear: Record<number, MonthActivity>;
}

export interface IndexedJournalItem {
  entry: JournalEntry;
  year: number;
  month: number;
  day: number;
  displayTitle: string;
  titleLower: string;
  bodyLower: string;
  plainBody: string;
  tagsLower: string[];
  haystack: string;
}

export interface IndexedReminderItem {
  entry: Reminder;
  year: number;
  month: number;
  day: number;
  titleLower: string;
  notesLower: string;
  plainNotes: string;
  haystack: string;
}

export interface SearchIndex {
  journals: IndexedJournalItem[];
  reminders: IndexedReminderItem[];
  tags: TagCount[];
  years: number[];
  recent: SearchResultItem[];
}

export interface PaginatedSearchResult {
  items: SearchResultItem[];
  total: number;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function buildIsoDate(year: number, monthIndex: number, day: number): string | null {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  const dt = new Date(year, monthIndex, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== monthIndex || dt.getDate() !== day) {
    return null;
  }
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseSearchQuery(rawQuery: string): ParsedQuery {
  const result: ParsedQuery = {
    tags: [],
    moods: [],
    month: null,
    year: null,
    day: null,
    exactDate: null,
    typeHint: null,
    completedHint: null,
    textTerms: [],
  };

  let working = rawQuery.trim();
  if (!working) return result;

  // Match ISO date YYYY-MM-DD
  working = working.replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (match, yStr, mStr, dStr) => {
    const iso = buildIsoDate(Number(yStr), Number(mStr) - 1, Number(dStr));
    if (iso) {
      result.exactDate = iso;
      result.year = Number(yStr);
      result.month = Number(mStr) - 1;
      result.day = Number(dStr);
      return ' ';
    }
    return match;
  });

  // Match DD-MM-YYYY or DD/MM/YYYY
  working = working.replace(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g, (match, dStr, mStr, yStr) => {
    const iso = buildIsoDate(Number(yStr), Number(mStr) - 1, Number(dStr));
    if (iso) {
      result.exactDate = iso;
      result.year = Number(yStr);
      result.month = Number(mStr) - 1;
      result.day = Number(dStr);
      return ' ';
    }
    return match;
  });

  const tokens = working
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i]!;
    const lower = raw.toLowerCase().replace(/[.,;:!?]+$/g, '');
    if (!lower) continue;

    // #tag syntax
    if (lower.startsWith('#') && lower.length > 1) {
      const tag = lower.slice(1);
      if (!result.tags.includes(tag)) result.tags.push(tag);
      continue;
    }

    // 4-digit year
    if (/^(19|20|21)\d{2}$/.test(lower) && result.year === null) {
      result.year = Number(lower);
      continue;
    }

    // Month name (optionally paired with adjacent day number, e.g. "15 desember")
    if (lower in MONTH_ALIASES && result.month === null) {
      result.month = MONTH_ALIASES[lower]!;
      const prevTerm = result.textTerms[result.textTerms.length - 1];
      if (prevTerm && /^\d{1,2}$/.test(prevTerm)) {
        const dNum = Number(prevTerm);
        if (dNum >= 1 && dNum <= 31) {
          result.day = dNum;
          result.textTerms.pop();
        }
      }
      continue;
    }

    // Mood keyword
    if (lower in MOOD_ALIASES) {
      const mood = MOOD_ALIASES[lower]!;
      if (!result.moods.includes(mood)) result.moods.push(mood);
      continue;
    }

    // Type / status hints (kept soft so words in body text can still match)
    if (lower === 'pengingat' || lower === 'reminder') {
      result.typeHint = 'reminder';
      continue;
    }
    if (lower === 'jurnal' || lower === 'catatan') {
      result.typeHint = 'journal';
      continue;
    }
    if (lower === 'selesai') {
      result.completedHint = true;
      continue;
    }
    if (lower === 'aktif' || lower === 'belum') {
      result.completedHint = false;
      continue;
    }

    result.textTerms.push(lower);
  }

  return result;
}

function buildSnippetFromPlain(cleaned: string, terms: string[], maxLen = 110): string {
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;

  const lower = cleaned.toLowerCase();
  let matchIdx = -1;
  for (const term of terms) {
    if (!term) continue;
    const idx = lower.indexOf(term.toLowerCase());
    if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
      matchIdx = idx;
    }
  }

  if (matchIdx === -1) {
    return `${cleaned.slice(0, maxLen).trimEnd()}…`;
  }

  const start = Math.max(0, matchIdx - 32);
  const end = Math.min(cleaned.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < cleaned.length ? '…' : '';
  return `${prefix}${cleaned.slice(start, end).trim()}${suffix}`;
}

export function buildSnippet(text: string, terms: string[], maxLen = 110): string {
  return buildSnippetFromPlain(stripMarkdown(text), terms, maxLen);
}

export function hasActiveSearch(query: string, filters: SearchFilters): boolean {
  return Boolean(
    query.trim() ||
      filters.type !== 'all' ||
      filters.mood !== null ||
      filters.tag !== null ||
      filters.month !== null ||
      filters.year !== null,
  );
}

function getDateParts(localDate: string): { year: number; month: number; day: number } {
  const dt = parseLocalDate(localDate);
  return {
    year: dt.getFullYear(),
    month: dt.getMonth(),
    day: dt.getDate(),
  };
}

export function buildSearchIndex(
  journals: JournalEntry[],
  reminders: Reminder[],
): SearchIndex {
  const indexedJournals: IndexedJournalItem[] = [];
  const indexedReminders: IndexedReminderItem[] = [];
  const tagMap = new Map<string, { display: string; count: number }>();
  const yearSet = new Set<number>();

  for (const j of journals) {
    if (j.deletedAt !== null) continue;
    const { year, month, day } = getDateParts(j.localDate);
    if (Number.isFinite(year)) yearSet.add(year);

    const displayTitle = j.title.trim() || 'Jurnal tanpa judul';
    const titleLower = j.title.toLowerCase();
    const bodyLower = j.body.toLowerCase();
    const plainBody = stripMarkdown(j.body);
    const tagsLower: string[] = [];
    for (const raw of j.tags ?? []) {
      const display = raw.trim();
      if (!display) continue;
      const key = display.toLowerCase();
      tagsLower.push(key);
      const prev = tagMap.get(key);
      if (prev) prev.count += 1;
      else tagMap.set(key, { display, count: 1 });
    }
    const dateLabel = formatLongDateId(j.localDate).toLowerCase();
    const moodLabel = j.mood ? MOOD_OPTIONS.find((m) => m.key === j.mood)?.label.toLowerCase() ?? '' : '';
    const haystack = `${titleLower} ${bodyLower} ${tagsLower.join(' ')} ${moodLabel} ${dateLabel} ${j.localDate}`;

    indexedJournals.push({
      entry: j,
      year,
      month,
      day,
      displayTitle,
      titleLower,
      bodyLower,
      plainBody,
      tagsLower,
      haystack,
    });
  }

  for (const r of reminders) {
    if (r.deletedAt !== null) continue;
    const { year, month, day } = getDateParts(r.localDate);
    if (Number.isFinite(year)) yearSet.add(year);

    const titleLower = r.title.toLowerCase();
    const notesLower = r.notes.toLowerCase();
    const plainNotes = stripMarkdown(r.notes);
    const dateLabel = formatLongDateId(r.localDate).toLowerCase();
    const statusLabel = r.completedAt ? 'selesai' : 'aktif belum';
    const haystack = `${titleLower} ${notesLower} ${r.dueTime} ${statusLabel} ${dateLabel} ${r.localDate}`;

    indexedReminders.push({
      entry: r,
      year,
      month,
      day,
      titleLower,
      notesLower,
      plainNotes,
      haystack,
    });
  }

  const tags = Array.from(tagMap.values())
    .map((v) => ({ tag: v.display, count: v.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  const years = Array.from(yearSet).sort((a, b) => b - a);

  const recentCandidates: Array<{
    sortDate: string;
    sortKey: number;
    kind: 'journal' | 'reminder';
    j?: IndexedJournalItem;
    r?: IndexedReminderItem;
  }> = [];

  for (const j of indexedJournals) {
    recentCandidates.push({ sortDate: j.entry.localDate, sortKey: j.entry.createdAt, kind: 'journal', j });
  }
  for (const r of indexedReminders) {
    recentCandidates.push({ sortDate: r.entry.localDate, sortKey: r.entry.createdAt, kind: 'reminder', r });
  }
  recentCandidates.sort((a, b) => b.sortDate.localeCompare(a.sortDate) || b.sortKey - a.sortKey);

  const recent: SearchResultItem[] = recentCandidates.slice(0, 5).map((item) => {
    if (item.kind === 'journal' && item.j) {
      const e = item.j.entry;
      return {
        id: e.id,
        type: 'journal',
        localDate: e.localDate,
        title: item.j.displayTitle,
        snippet: buildSnippetFromPlain(item.j.plainBody, [], 92),
        mood: e.mood,
        tags: e.tags,
        dueTime: null,
        completedAt: null,
        updatedKey: e.createdAt,
        score: 0,
      };
    }
    const e = item.r!.entry;
    return {
      id: e.id,
      type: 'reminder',
      localDate: e.localDate,
      title: e.title,
      snippet: buildSnippetFromPlain(item.r!.plainNotes, [], 92),
      mood: null,
      tags: [],
      dueTime: e.dueTime,
      completedAt: e.completedAt,
      updatedKey: e.createdAt,
      score: 0,
    };
  });

  return {
    journals: indexedJournals,
    reminders: indexedReminders,
    tags,
    years,
    recent,
  };
}

export function searchIndexedItems(
  index: SearchIndex,
  query: string,
  filters: SearchFilters,
  limit?: number,
): PaginatedSearchResult {
  const parsed = parseSearchQuery(query);
  const activeType: SearchTypeFilter = filters.type !== 'all' ? filters.type : parsed.typeHint ?? 'all';
  const normalizedTagFilter = filters.tag !== null ? normalize(filters.tag) : null;

  type ScoredCandidate = {
    score: number;
    localDate: string;
    dueTime: string;
    kind: 'journal' | 'reminder';
    j?: IndexedJournalItem;
    r?: IndexedReminderItem;
  };
  const candidates: ScoredCandidate[] = [];

  if (activeType === 'all' || activeType === 'journal') {
    for (const item of index.journals) {
      const j = item.entry;
      if (filters.year !== null && item.year !== filters.year) continue;
      if (filters.month !== null && item.month !== filters.month) continue;
      if (filters.mood !== null && j.mood !== filters.mood) continue;
      if (normalizedTagFilter !== null && !item.tagsLower.some((t) => t === normalizedTagFilter)) continue;

      if (parsed.exactDate && j.localDate !== parsed.exactDate) continue;
      if (!parsed.exactDate) {
        if (parsed.year !== null && item.year !== parsed.year) continue;
        if (parsed.month !== null && item.month !== parsed.month) continue;
        if (parsed.day !== null && item.day !== parsed.day) continue;
      }
      if (parsed.completedHint !== null) continue;
      if (parsed.moods.length > 0 && (!j.mood || !parsed.moods.includes(j.mood))) continue;

      if (parsed.tags.length > 0) {
        const allTagsMatch = parsed.tags.every((qt) => item.tagsLower.some((t) => t.includes(qt)));
        if (!allTagsMatch) continue;
      }

      let score = 10;
      let textMatched = true;
      for (const term of parsed.textTerms) {
        if (!item.haystack.includes(term)) {
          textMatched = false;
          break;
        }
        if (item.titleLower.includes(term)) score += 12;
        else if (item.tagsLower.some((t) => t.includes(term))) score += 10;
        else if (item.bodyLower.includes(term)) score += 5;
        else score += 3;
      }
      if (!textMatched) continue;

      if (parsed.exactDate) score += 20;
      if (parsed.tags.length > 0) score += 10;
      if (parsed.moods.length > 0) score += 8;

      candidates.push({
        score,
        localDate: j.localDate,
        dueTime: '',
        kind: 'journal',
        j: item,
      });
    }
  }

  if (activeType === 'all' || activeType === 'reminder') {
    for (const item of index.reminders) {
      const r = item.entry;
      if (filters.mood !== null || filters.tag !== null) continue;
      if (parsed.moods.length > 0 || parsed.tags.length > 0) continue;

      if (filters.year !== null && item.year !== filters.year) continue;
      if (filters.month !== null && item.month !== filters.month) continue;

      if (parsed.exactDate && r.localDate !== parsed.exactDate) continue;
      if (!parsed.exactDate) {
        if (parsed.year !== null && item.year !== parsed.year) continue;
        if (parsed.month !== null && item.month !== parsed.month) continue;
        if (parsed.day !== null && item.day !== parsed.day) continue;
      }

      if (parsed.completedHint === true && r.completedAt === null) continue;
      if (parsed.completedHint === false && r.completedAt !== null) continue;

      let score = 9;
      let textMatched = true;
      for (const term of parsed.textTerms) {
        if (!item.haystack.includes(term)) {
          textMatched = false;
          break;
        }
        if (item.titleLower.includes(term)) score += 12;
        else if (item.notesLower.includes(term)) score += 6;
        else score += 3;
      }
      if (!textMatched) continue;

      if (parsed.exactDate) score += 20;
      if (parsed.typeHint === 'reminder') score += 8;

      candidates.push({
        score,
        localDate: r.localDate,
        dueTime: r.dueTime,
        kind: 'reminder',
        r: item,
      });
    }
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      b.localDate.localeCompare(a.localDate) ||
      b.dueTime.localeCompare(a.dueTime),
  );

  const total = candidates.length;
  const sliced = typeof limit === 'number' && limit > 0 ? candidates.slice(0, limit) : candidates;

  const items: SearchResultItem[] = sliced.map((c) => {
    if (c.kind === 'journal' && c.j) {
      const j = c.j.entry;
      return {
        id: j.id,
        type: 'journal',
        localDate: j.localDate,
        title: c.j.displayTitle,
        snippet: buildSnippetFromPlain(c.j.plainBody, parsed.textTerms),
        mood: j.mood,
        tags: j.tags,
        dueTime: null,
        completedAt: null,
        updatedKey: j.createdAt,
        score: c.score,
      };
    }
    const r = c.r!.entry;
    return {
      id: r.id,
      type: 'reminder',
      localDate: r.localDate,
      title: r.title,
      snippet: buildSnippetFromPlain(c.r!.plainNotes, parsed.textTerms),
      mood: null,
      tags: [],
      dueTime: r.dueTime,
      completedAt: r.completedAt,
      updatedKey: r.createdAt,
      score: c.score,
    };
  });

  return { items, total };
}

export function searchItems(
  journals: JournalEntry[],
  reminders: Reminder[],
  query: string,
  filters: SearchFilters,
): SearchResultItem[] {
  const parsed = parseSearchQuery(query);
  const activeType: SearchTypeFilter = filters.type !== 'all' ? filters.type : parsed.typeHint ?? 'all';
  const results: SearchResultItem[] = [];

  // Score & filter journals
  if (activeType === 'all' || activeType === 'journal') {
    for (const j of journals) {
      if (j.deletedAt !== null) continue;
      const dateParts = getDateParts(j.localDate);

      if (filters.year !== null && dateParts.year !== filters.year) continue;
      if (filters.month !== null && dateParts.month !== filters.month) continue;
      if (filters.mood !== null && j.mood !== filters.mood) continue;
      if (
        filters.tag !== null &&
        !j.tags.some((t) => normalize(t) === normalize(filters.tag!))
      ) {
        continue;
      }

      if (parsed.exactDate && j.localDate !== parsed.exactDate) continue;
      if (!parsed.exactDate) {
        if (parsed.year !== null && dateParts.year !== parsed.year) continue;
        if (parsed.month !== null && dateParts.month !== parsed.month) continue;
        if (parsed.day !== null && dateParts.day !== parsed.day) continue;
      }
      if (parsed.completedHint !== null) continue;
      if (parsed.moods.length > 0 && (!j.mood || !parsed.moods.includes(j.mood))) continue;

      const tagsLower = j.tags.map(normalize);
      if (parsed.tags.length > 0) {
        const allTagsMatch = parsed.tags.every((qt) => tagsLower.some((t) => t.includes(qt)));
        if (!allTagsMatch) continue;
      }

      const titleLower = j.title.toLowerCase();
      const bodyLower = j.body.toLowerCase();
      const dateLabel = formatLongDateId(j.localDate).toLowerCase();
      const moodLabel = j.mood ? MOOD_OPTIONS.find((m) => m.key === j.mood)?.label.toLowerCase() ?? '' : '';
      const haystack = `${titleLower} ${bodyLower} ${tagsLower.join(' ')} ${moodLabel} ${dateLabel} ${j.localDate}`;

      let score = 10;
      let textMatched = true;
      for (const term of parsed.textTerms) {
        if (!haystack.includes(term)) {
          textMatched = false;
          break;
        }
        if (titleLower.includes(term)) score += 12;
        else if (tagsLower.some((t) => t.includes(term))) score += 10;
        else if (bodyLower.includes(term)) score += 5;
        else score += 3;
      }
      if (!textMatched) continue;

      if (parsed.exactDate) score += 20;
      if (parsed.tags.length > 0) score += 10;
      if (parsed.moods.length > 0) score += 8;

      results.push({
        id: j.id,
        type: 'journal',
        localDate: j.localDate,
        title: j.title.trim() || 'Jurnal tanpa judul',
        snippet: buildSnippet(j.body, parsed.textTerms),
        mood: j.mood,
        tags: j.tags,
        dueTime: null,
        completedAt: null,
        updatedKey: j.createdAt,
        score,
      });
    }
  }

  // Score & filter reminders
  if (activeType === 'all' || activeType === 'reminder') {
    for (const r of reminders) {
      if (r.deletedAt !== null) continue;
      // If user explicitly filters by mood or tag, journals-only fields exclude reminders
      if (filters.mood !== null || filters.tag !== null) continue;
      if (parsed.moods.length > 0 || parsed.tags.length > 0) continue;

      const dateParts = getDateParts(r.localDate);
      if (filters.year !== null && dateParts.year !== filters.year) continue;
      if (filters.month !== null && dateParts.month !== filters.month) continue;

      if (parsed.exactDate && r.localDate !== parsed.exactDate) continue;
      if (!parsed.exactDate) {
        if (parsed.year !== null && dateParts.year !== parsed.year) continue;
        if (parsed.month !== null && dateParts.month !== parsed.month) continue;
        if (parsed.day !== null && dateParts.day !== parsed.day) continue;
      }

      if (parsed.completedHint === true && r.completedAt === null) continue;
      if (parsed.completedHint === false && r.completedAt !== null) continue;

      const titleLower = r.title.toLowerCase();
      const notesLower = r.notes.toLowerCase();
      const dateLabel = formatLongDateId(r.localDate).toLowerCase();
      const statusLabel = r.completedAt ? 'selesai' : 'aktif belum';
      const haystack = `${titleLower} ${notesLower} ${r.dueTime} ${statusLabel} ${dateLabel} ${r.localDate}`;

      let score = 9;
      let textMatched = true;
      for (const term of parsed.textTerms) {
        if (!haystack.includes(term)) {
          textMatched = false;
          break;
        }
        if (titleLower.includes(term)) score += 12;
        else if (notesLower.includes(term)) score += 6;
        else score += 3;
      }
      if (!textMatched) continue;

      if (parsed.exactDate) score += 20;
      if (parsed.typeHint === 'reminder') score += 8;

      results.push({
        id: r.id,
        type: 'reminder',
        localDate: r.localDate,
        title: r.title,
        snippet: buildSnippet(r.notes, parsed.textTerms),
        mood: null,
        tags: [],
        dueTime: r.dueTime,
        completedAt: r.completedAt,
        updatedKey: r.createdAt,
        score,
      });
    }
  }

  return results.sort(
    (a, b) =>
      b.score - a.score ||
      b.localDate.localeCompare(a.localDate) ||
      (b.dueTime ?? '').localeCompare(a.dueTime ?? ''),
  );
}

export function getRecentItems(
  journals: JournalEntry[],
  reminders: Reminder[],
  limit = 5,
): SearchResultItem[] {
  const combined: SearchResultItem[] = [];

  for (const j of journals) {
    if (j.deletedAt !== null) continue;
    combined.push({
      id: j.id,
      type: 'journal',
      localDate: j.localDate,
      title: j.title.trim() || 'Jurnal tanpa judul',
      snippet: buildSnippet(j.body, [], 92),
      mood: j.mood,
      tags: j.tags,
      dueTime: null,
      completedAt: null,
      updatedKey: j.createdAt,
      score: 0,
    });
  }

  for (const r of reminders) {
    if (r.deletedAt !== null) continue;
    combined.push({
      id: r.id,
      type: 'reminder',
      localDate: r.localDate,
      title: r.title,
      snippet: buildSnippet(r.notes, [], 92),
      mood: null,
      tags: [],
      dueTime: r.dueTime,
      completedAt: r.completedAt,
      updatedKey: r.createdAt,
      score: 0,
    });
  }

  return combined
    .sort((a, b) => b.localDate.localeCompare(a.localDate) || b.updatedKey - a.updatedKey)
    .slice(0, limit);
}

export function extractTagCounts(journals: JournalEntry[]): TagCount[] {
  const map = new Map<string, { display: string; count: number }>();
  for (const j of journals) {
    if (j.deletedAt !== null) continue;
    for (const raw of j.tags ?? []) {
      const display = raw.trim();
      if (!display) continue;
      const key = display.toLowerCase();
      const prev = map.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        map.set(key, { display, count: 1 });
      }
    }
  }
  return Array.from(map.values())
    .map((v) => ({ tag: v.display, count: v.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function buildActivityIndex(
  journals: JournalEntry[],
  reminders: Reminder[],
): ActivityIndex {
  const byYearMonth: Record<string, MonthActivity> = {};
  const byYear: Record<number, MonthActivity> = {};

  for (const j of journals) {
    if (j.deletedAt !== null) continue;
    const parts = j.localDate.split('-');
    const year = Number(parts[0]);
    const ym = `${parts[0]}-${parts[1]}`;
    if (!Number.isFinite(year)) continue;

    const ymEntry = byYearMonth[ym] ?? { hasJournal: false, reminderCount: 0 };
    ymEntry.hasJournal = true;
    byYearMonth[ym] = ymEntry;

    const yEntry = byYear[year] ?? { hasJournal: false, reminderCount: 0 };
    yEntry.hasJournal = true;
    byYear[year] = yEntry;
  }

  for (const r of reminders) {
    if (r.deletedAt !== null) continue;
    const parts = r.localDate.split('-');
    const year = Number(parts[0]);
    const ym = `${parts[0]}-${parts[1]}`;
    if (!Number.isFinite(year)) continue;

    const ymEntry = byYearMonth[ym] ?? { hasJournal: false, reminderCount: 0 };
    ymEntry.reminderCount += 1;
    byYearMonth[ym] = ymEntry;

    const yEntry = byYear[year] ?? { hasJournal: false, reminderCount: 0 };
    yEntry.reminderCount += 1;
    byYear[year] = yEntry;
  }

  return { byYearMonth, byYear };
}

export function formatMonthYearFilterLabel(month: number | null, year: number | null): string {
  if (month !== null && year !== null) return `${MONTH_NAMES_ID[month]} ${year}`;
  if (month !== null) return `${MONTH_NAMES_ID[month]}`;
  if (year !== null) return `${year}`;
  return '';
}

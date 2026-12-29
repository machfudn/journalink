<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { App as CapApp } from '@capacitor/app';
  import { Network } from '@capacitor/network';
  import { Capacitor } from '@capacitor/core';
  import type { AuthUser, ConflictSnapshot, JournalEntry, Mood, Reminder } from '@journalink/shared';
  import {
    AlertTriangle,
    Bell,
    BookOpen,
    CalendarCheck,
    Calendar as CalendarIcon,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    LogOut,
    Moon,
    Search,
    Sun,
  } from 'lucide-svelte';
  import Spinner from './components/Spinner.svelte';
  import {
    MONTH_NAMES_ID,
    addDays,
    formatDisplayDate,
    formatLongDateId,
    formatTime,
    parseLocalDate,
    toLocalDateStr,
    todayStr,
  } from './lib/date.js';
  import { getStorage, type StorageAdapter } from './lib/storage/index.js';
  import { syncEngine, type SyncStatus } from './lib/sync/engine.js';
  import {
    loginApi,
    logoutApi,
    registerApi,
    setAuthEventHandlers,
    tryRefreshSessionWithUser,
  } from './lib/sync/api.js';
  import { checkDueWebReminders, requestWebNotificationPermission } from './lib/notify/web.js';
  import SyncStatusPill from './components/SyncStatusPill.svelte';
  import MonthGrid from './components/MonthGrid.svelte';
  import WeekStrip from './components/WeekStrip.svelte';
  import JournalEditor from './components/JournalEditor.svelte';
  import ReminderList from './components/ReminderList.svelte';
  import ConfirmActionModal from './components/ConfirmActionModal.svelte';
  import {
    buildActivityIndex,
    buildSearchIndex,
    type SearchIndex,
    type SearchResultItem,
  } from './lib/search.js';

  const today = todayStr();
  let storage = $state<StorageAdapter | null>(null);
  let user = $state<AuthUser | null>(null);

  let selectedDate = $state(today);
  let viewYear = $state(parseLocalDate(today).getFullYear());
  let viewMonth = $state(parseLocalDate(today).getMonth());

  let theme = $state<'light' | 'dark'>('light');
  let autoSaveEnabled = $state(true);
  let pendingDateSwitch = $state<string | null>(null);
  let showAuthModal = $state(false);
  let showConflictDrawer = $state(false);
  let showMobileMonth = $state(false);
  let showMonthPicker = $state(false);
  let showSearchModal = $state(false);
  let monthPickerContainerEl = $state<HTMLDivElement | null>(null);
  let journalEditorRef = $state<{
    flushSave: () => Promise<void>;
    hasUnsavedChanges: () => boolean;
    discardChanges: () => void;
  } | null>(null);
  let highlightedReminderId = $state<string | null>(null);
  let highlightReminderTimer: ReturnType<typeof setTimeout> | null = null;

  let syncStatus = $state<SyncStatus>('idle');
  let pendingCount = $state(0);
  let syncError = $state<string | undefined>(undefined);

  let currentJournal = $state<JournalEntry | null>(null);
  let currentReminders = $state<Reminder[]>([]);
  const dayCache = new Map<string, { journal: JournalEntry | null; reminders: Reminder[] }>();
  let allJournals = $state<JournalEntry[]>([]);
  let allReminders = $state<Reminder[]>([]);
  let cachedSearchIndex = $state<SearchIndex | null>(null);
  let globalCacheDirty = true;
  let isLoadingGlobalData = $state(false);
  let upcomingRemindersCache: Reminder[] = [];
  let upcomingRemindersDirty = true;
  let monthIndicators = $state<Record<string, { hasJournal: boolean; reminderCount: number; hasConflict: boolean }>>({});
  let conflicts = $state<ConflictSnapshot[]>([]);
  let activeToast = $state<{ title: string; body: string } | null>(null);
  let sessionExpiredNotice = $state<string | null>(null);
  let isLoggingOut = $state(false);
  let logoutPendingCount = $state<number | null>(null);
  let pendingAuthMerge = $state<{
    user: AuthUser;
    journalCount: number;
    reminderCount: number;
    pendingCount: number;
  } | null>(null);
  let isProcessingAuthMerge = $state(false);
  let explicitlyLoggedOut = false;
  let isRestoringSession = false;
  let resumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  const isNative = Capacitor.isNativePlatform();
  const activeUserId = $derived(user?.id ?? 'local');
  const activityIndex = $derived(
    showMonthPicker ? buildActivityIndex(allJournals, allReminders) : { byYearMonth: {}, byYear: {} },
  );

  async function persistCachedUser(nextUser: AuthUser | null) {
    if (!storage) return;
    await storage.setMeta('cachedUser', nextUser ? JSON.stringify(nextUser) : '');
  }

  function parseCachedUser(raw: string | null): AuthUser | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<AuthUser>;
      if (parsed && typeof parsed.id === 'string' && typeof parsed.email === 'string') {
        return {
          id: parsed.id,
          email: parsed.email,
          displayName: typeof parsed.displayName === 'string' ? parsed.displayName : parsed.email,
          createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
        };
      }
    } catch {
      // Ignore corrupt cache
    }
    return null;
  }

  function markGlobalCacheDirty(markUpcoming = false) {
    globalCacheDirty = true;
    cachedSearchIndex = null;
    if (markUpcoming) upcomingRemindersDirty = true;
  }

  function updateDayIndicator(
    dateStr: string,
    patch: Partial<{ hasJournal: boolean; reminderCount: number; hasConflict: boolean }>,
  ) {
    const prev = monthIndicators[dateStr] ?? { hasJournal: false, reminderCount: 0, hasConflict: false };
    monthIndicators = {
      ...monthIndicators,
      [dateStr]: { ...prev, ...patch },
    };
  }

  async function ensureGlobalData() {
    if (!storage || isLoadingGlobalData) return;
    if (!globalCacheDirty && cachedSearchIndex !== null) return;
    isLoadingGlobalData = true;
    try {
      const [everyJournal, everyReminder] = globalCacheDirty
        ? await Promise.all([
            storage.getAllActiveJournals(),
            storage.getAllActiveReminders(),
          ])
        : [allJournals, allReminders];
      allJournals = everyJournal;
      allReminders = everyReminder;
      cachedSearchIndex = buildSearchIndex(everyJournal, everyReminder);
      globalCacheDirty = false;
    } finally {
      isLoadingGlobalData = false;
    }
  }

  async function refreshUpcomingRemindersCache() {
    if (!storage) return;
    upcomingRemindersCache = await storage.getUpcomingActiveReminders();
    upcomingRemindersDirty = false;
  }

  function applyTheme(next: 'light' | 'dark') {
    theme = next;
    document.documentElement.setAttribute('data-theme', next);
    void storage?.setMeta('theme', next);
  }

  function handleToggleAutoSave(next: boolean) {
    autoSaveEnabled = next;
    void storage?.setMeta('autoSave', next ? '1' : '0');
  }

  async function refreshDayData(dateStr = selectedDate) {
    if (!storage) return;
    const [journalToday, remindersToday, outboxCount] = await Promise.all([
      storage.getJournalByDate(dateStr),
      storage.getRemindersByDate(dateStr),
      storage.countOutbox(),
    ]);
    dayCache.set(dateStr, { journal: journalToday, reminders: remindersToday });
    if (dateStr === selectedDate) {
      currentJournal = journalToday;
      currentReminders = remindersToday;
    }
    pendingCount = outboxCount;
  }

  async function refreshMonthData(year = viewYear, month = viewMonth) {
    if (!storage) return;
    const monthStart = toLocalDateStr(new Date(year, month, 1 - 7));
    const monthEnd = toLocalDateStr(new Date(year, month + 1, 14));

    const [journalDates, reminderCounts, unresolved] = await Promise.all([
      storage.getJournalDatesInRange(monthStart, monthEnd),
      storage.getReminderCountsInRange(monthStart, monthEnd),
      storage.getUnresolvedConflicts(),
    ]);

    const map: Record<string, { hasJournal: boolean; reminderCount: number; hasConflict: boolean }> = {};
    for (const date of journalDates) {
      map[date] = { hasJournal: true, reminderCount: 0, hasConflict: false };
    }
    for (const [date, count] of Object.entries(reminderCounts)) {
      const prev = map[date] ?? { hasJournal: false, reminderCount: 0, hasConflict: false };
      prev.reminderCount = count;
      map[date] = prev;
    }
    for (const c of unresolved) {
      const prev = map[c.localDate] ?? { hasJournal: false, reminderCount: 0, hasConflict: false };
      prev.hasConflict = true;
      map[c.localDate] = prev;
    }

    monthIndicators = map;
    conflicts = unresolved;
  }

  async function refreshCalendarData() {
    if (!storage) return;
    await Promise.all([refreshMonthData(), refreshDayData()]);
    if (showMonthPicker || showSearchModal) {
      await ensureGlobalData();
    }
  }

  function handleSelectMonthYear(year: number, monthIndex: number) {
    viewYear = year;
    viewMonth = monthIndex;
    showMobileMonth = true;
    void refreshMonthData(year, monthIndex);
  }

  async function handleSelectSearchResult(item: SearchResultItem) {
    showSearchModal = false;
    await selectDate(item.localDate);
    if (item.type === 'reminder') {
      highlightedReminderId = item.id;
      if (highlightReminderTimer) clearTimeout(highlightReminderTimer);
      highlightReminderTimer = setTimeout(() => {
        if (highlightedReminderId === item.id) highlightedReminderId = null;
      }, 2200);
    }
  }

  function toggleMonthPicker() {
    const next = !showMonthPicker;
    showMonthPicker = next;
    if (next) void ensureGlobalData();
  }

  function openSearch() {
    showMonthPicker = false;
    showSearchModal = true;
    void ensureGlobalData();
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (!showMonthPicker || !monthPickerContainerEl) return;
    if (!monthPickerContainerEl.contains(e.target as Node)) {
      showMonthPicker = false;
    }
  }

  async function applyDateSelection(dateStr: string) {
    if (!storage) {
      selectedDate = dateStr;
      return;
    }
    const dt = parseLocalDate(dateStr);
    const nextYear = dt.getFullYear();
    const nextMonth = dt.getMonth();
    const monthChanged = nextYear !== viewYear || nextMonth !== viewMonth;

    const cached = dayCache.get(dateStr);
    if (cached) {
      // Instant hit: update selectedDate + editor content synchronously in one tick
      selectedDate = dateStr;
      currentJournal = cached.journal;
      currentReminders = cached.reminders;
    } else {
      // Fetch new day data BEFORE switching selectedDate so JournalEditor never sees (newDate, oldEntry)
      const [journalToday, remindersToday, outboxCount] = await Promise.all([
        storage.getJournalByDate(dateStr),
        storage.getRemindersByDate(dateStr),
        storage.countOutbox(),
      ]);
      dayCache.set(dateStr, { journal: journalToday, reminders: remindersToday });
      selectedDate = dateStr;
      currentJournal = journalToday;
      currentReminders = remindersToday;
      pendingCount = outboxCount;
    }

    if (monthChanged) {
      viewYear = nextYear;
      viewMonth = nextMonth;
      void refreshMonthData(nextYear, nextMonth);
    }
  }

  async function selectDate(dateStr: string) {
    if (dateStr !== selectedDate && journalEditorRef?.hasUnsavedChanges()) {
      if (autoSaveEnabled) {
        await journalEditorRef.flushSave();
      } else {
        pendingDateSwitch = dateStr;
        return;
      }
    }
    await applyDateSelection(dateStr);
  }

  async function confirmSaveAndSwitch() {
    const target = pendingDateSwitch;
    if (!target) return;
    await journalEditorRef?.flushSave();
    pendingDateSwitch = null;
    await applyDateSelection(target);
  }

  async function confirmDiscardAndSwitch() {
    const target = pendingDateSwitch;
    if (!target) return;
    journalEditorRef?.discardChanges();
    pendingDateSwitch = null;
    await applyDateSelection(target);
  }

  function cancelDateSwitch() {
    pendingDateSwitch = null;
  }

  function shiftMonth(delta: number) {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    viewYear = dt.getFullYear();
    viewMonth = dt.getMonth();
    void refreshMonthData(viewYear, viewMonth);
  }

  async function handleSaveJournal(data: { title: string; body: string; mood: Mood | null; tags: string[] }): Promise<JournalEntry> {
    const saved = await syncEngine.saveJournal({
      userId: activeUserId,
      localDate: selectedDate,
      ...data,
    });
    const nextReminders = dayCache.get(selectedDate)?.reminders ?? currentReminders;
    dayCache.set(selectedDate, { journal: saved, reminders: nextReminders });
    currentJournal = saved;
    updateDayIndicator(selectedDate, { hasJournal: true });
    markGlobalCacheDirty();
    if (storage) pendingCount = await storage.countOutbox();
    return saved;
  }

  function showToast(title: string, body: string) {
    activeToast = { title, body };
    setTimeout(() => {
      if (activeToast?.title === title && activeToast?.body === body) activeToast = null;
    }, 6000);
  }

  async function handleDeleteJournal(entry: JournalEntry) {
    try {
      await syncEngine.deleteJournal(entry);
      const nextReminders = dayCache.get(entry.localDate)?.reminders ?? currentReminders;
      dayCache.set(entry.localDate, { journal: null, reminders: nextReminders });
      if (entry.localDate === selectedDate) currentJournal = null;
      updateDayIndicator(entry.localDate, { hasJournal: false });
      markGlobalCacheDirty();
      if (storage) pendingCount = await storage.countOutbox();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus catatan';
      showToast('Gagal menghapus catatan', msg);
      throw err;
    }
  }

  async function handleAddReminder(data: { title: string; dueTime: string; notes: string }) {
    const saved = await syncEngine.saveReminder({
      userId: activeUserId,
      localDate: selectedDate,
      title: data.title,
      dueTime: data.dueTime,
      notes: data.notes,
      completedAt: null,
    });
    if (!Capacitor.isNativePlatform()) {
      void requestWebNotificationPermission();
    }
    const nextList = [...currentReminders, saved].sort((a, b) => a.dueTime.localeCompare(b.dueTime));
    currentReminders = nextList;
    dayCache.set(selectedDate, { journal: currentJournal, reminders: nextList });
    updateDayIndicator(selectedDate, { reminderCount: nextList.length });
    markGlobalCacheDirty(true);
    if (storage) pendingCount = await storage.countOutbox();
  }

  async function handleUpdateReminder(
    reminder: Reminder,
    data: { localDate: string; title: string; dueTime: string; notes: string },
  ) {
    const saved = await syncEngine.saveReminder({
      userId: activeUserId,
      existing: reminder,
      localDate: data.localDate,
      dueTime: data.dueTime,
      title: data.title,
      notes: data.notes,
      completedAt: reminder.completedAt,
    });
    if (data.localDate !== reminder.localDate) {
      showToast('Pengingat dipindahkan', `Dipindahkan ke tanggal ${formatDisplayDate(data.localDate)}.`);
      dayCache.delete(reminder.localDate);
      dayCache.delete(data.localDate);
      markGlobalCacheDirty(true);
      await refreshCalendarData();
    } else {
      const nextList = currentReminders
        .map((r) => (r.id === saved.id ? saved : r))
        .sort((a, b) => a.dueTime.localeCompare(b.dueTime));
      currentReminders = nextList;
      dayCache.set(reminder.localDate, { journal: currentJournal, reminders: nextList });
      markGlobalCacheDirty(true);
      if (storage) pendingCount = await storage.countOutbox();
    }
  }

  async function handleToggleReminder(reminder: Reminder) {
    const saved = await syncEngine.saveReminder({
      userId: activeUserId,
      existing: reminder,
      localDate: reminder.localDate,
      dueTime: reminder.dueTime,
      title: reminder.title,
      notes: reminder.notes,
      completedAt: reminder.completedAt ? null : Date.now(),
    });
    const nextList = currentReminders.map((r) => (r.id === saved.id ? saved : r));
    currentReminders = nextList;
    dayCache.set(reminder.localDate, { journal: currentJournal, reminders: nextList });
    markGlobalCacheDirty(true);
    if (storage) pendingCount = await storage.countOutbox();
  }

  async function handleDeleteReminder(reminder: Reminder) {
    try {
      await syncEngine.deleteReminder(reminder);
      const nextList = currentReminders.filter((r) => r.id !== reminder.id);
      currentReminders = nextList;
      dayCache.set(reminder.localDate, { journal: currentJournal, reminders: nextList });
      updateDayIndicator(reminder.localDate, { reminderCount: nextList.length });
      markGlobalCacheDirty(true);
      if (storage) pendingCount = await storage.countOutbox();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus pengingat';
      showToast('Gagal menghapus pengingat', msg);
      throw err;
    }
  }

  async function handleRestoreConflict(cf: ConflictSnapshot) {
    await syncEngine.saveJournal({
      userId: activeUserId,
      localDate: cf.localDate,
      title: cf.losingTitle,
      body: cf.losingBody,
      mood: currentJournal?.mood ?? null,
      tags: currentJournal ? Array.from(currentJournal.tags, String) : [],
    });
    await syncEngine.resolveConflict(cf.id);
    await selectDate(cf.localDate);
  }

  async function handleDismissConflict(cf: ConflictSnapshot) {
    await syncEngine.resolveConflict(cf.id);
    await refreshCalendarData();
  }

  async function resetLocalUiState() {
    showConflictDrawer = false;
    showSearchModal = false;
    showMonthPicker = false;
    pendingDateSwitch = null;
    if (highlightReminderTimer) {
      clearTimeout(highlightReminderTimer);
      highlightReminderTimer = null;
    }
    highlightedReminderId = null;

    currentJournal = null;
    currentReminders = [];
    dayCache.clear();
    allJournals = [];
    allReminders = [];
    cachedSearchIndex = null;
    monthIndicators = {};
    conflicts = [];
    pendingCount = 0;
    upcomingRemindersCache = [];
    globalCacheDirty = true;
    upcomingRemindersDirty = true;

    await tick();
    journalEditorRef?.discardChanges();
    await refreshCalendarData();
  }

  async function completeLoginSync(targetUser: AuthUser, mode: 'merge' | 'discard') {
    await storage?.setMeta('pendingAuthMerge', '0');
    if (mode === 'discard') {
      await syncEngine.clearAllUserData();
      await resetLocalUiState();
    }
    user = targetUser;
    await persistCachedUser(targetUser);
    syncEngine.setAuthenticated(true);
    explicitlyLoggedOut = false;
    sessionExpiredNotice = null;
    await storage?.setMeta('loggedOut', '0');
    markGlobalCacheDirty(true);
    // Non-blocking: close AuthModal immediately and sync in background via SyncStatusPill
    void syncEngine.syncNow(true);
  }

  async function handleAuthenticatedUser(nextUser: AuthUser) {
    // Persist logged-in intent so a reload/reopen keeps the session and re-prompts if merge is unresolved
    explicitlyLoggedOut = false;
    await storage?.setMeta('loggedOut', '0');

    const summary = await syncEngine.getLocalDataSummary();
    const hasLocalData =
      summary.journalCount > 0 || summary.reminderCount > 0 || summary.pendingCount > 0;

    if (hasLocalData) {
      await storage?.setMeta('pendingAuthMerge', '1');
      pendingAuthMerge = {
        user: nextUser,
        journalCount: summary.journalCount,
        reminderCount: summary.reminderCount,
        pendingCount: summary.pendingCount,
      };
      return;
    }
    await completeLoginSync(nextUser, 'merge');
  }

  async function resolveAuthMerge(mode: 'merge' | 'discard') {
    const pending = pendingAuthMerge;
    if (!pending || isProcessingAuthMerge) return;
    isProcessingAuthMerge = true;
    try {
      await completeLoginSync(pending.user, mode);
      pendingAuthMerge = null;
      if (mode === 'discard') {
        showToast('Data lokal dihapus', `Menampilkan data akun ${pending.user.email}.`);
      } else {
        showToast('Data digabungkan', `Catatan lokal disinkronkan ke ${pending.user.email}.`);
      }
    } finally {
      isProcessingAuthMerge = false;
    }
  }

  async function handleLogin(email: string, password: string) {
    const res = await loginApi(email, password, syncEngine.getDeviceId());
    await handleAuthenticatedUser(res.user);
  }

  async function handleRegister(email: string, password: string, displayName: string) {
    const res = await registerApi(email, password, displayName, syncEngine.getDeviceId());
    await handleAuthenticatedUser(res.user);
  }

  async function finalizeLogout() {
    explicitlyLoggedOut = true;
    sessionExpiredNotice = null;
    logoutPendingCount = null;
    pendingAuthMerge = null;
    await storage?.setMeta('pendingAuthMerge', '0');
    await storage?.setMeta('loggedOut', '1');
    await persistCachedUser(null);
    await logoutApi();
    user = null;
    syncEngine.setAuthenticated(false);
    syncStatus = 'idle';
    syncError = undefined;
    await syncEngine.clearAllUserData();
    await resetLocalUiState();
    showToast('Berhasil keluar', 'Data akun telah dibersihkan dari perangkat.');
  }

  async function handleLogout() {
    if (isLoggingOut) return;
    isLoggingOut = true;
    try {
      await journalEditorRef?.flushSave();
      if (navigator.onLine && user) {
        await syncEngine.syncNow(true);
      }
      const remaining = (await storage?.countOutbox()) ?? 0;
      if (remaining > 0) {
        logoutPendingCount = remaining;
        return;
      }
      await finalizeLogout();
    } finally {
      isLoggingOut = false;
    }
  }

  async function confirmForceLogout() {
    if (isLoggingOut) return;
    isLoggingOut = true;
    try {
      await finalizeLogout();
    } finally {
      isLoggingOut = false;
    }
  }

  async function restoreSessionIfNeeded() {
    if (pendingAuthMerge !== null || explicitlyLoggedOut || isRestoringSession || !navigator.onLine) return;
    isRestoringSession = true;
    try {
      const outcome = await tryRefreshSessionWithUser({ notifyOnFail: true });
      if (outcome.status === 'ok' && outcome.user) {
        const awaitingMerge = (await storage?.getMeta('pendingAuthMerge')) === '1';
        if (awaitingMerge) {
          await handleAuthenticatedUser(outcome.user);
          return;
        }
        user = outcome.user;
        await persistCachedUser(outcome.user);
        syncEngine.setAuthenticated(true);
        sessionExpiredNotice = null;
        void syncEngine.syncNow(true);
      }
    } finally {
      isRestoringSession = false;
    }
  }

  function handleAppResume() {
    if (resumeDebounceTimer) clearTimeout(resumeDebounceTimer);
    resumeDebounceTimer = setTimeout(() => {
      resumeDebounceTimer = null;
      if (!navigator.onLine) {
        syncStatus = 'offline';
        return;
      }
      if (user) {
        syncEngine.scheduleResumeSync(15_000);
      } else {
        void restoreSessionIfNeeded();
      }
    }, 600);
  }

  function handleKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (showSearchModal) showSearchModal = false;
      else openSearch();
      return;
    }

    if (pendingDateSwitch !== null) {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelDateSwitch();
      }
      return;
    }

    if (showSearchModal || showMonthPicker || showAuthModal || showConflictDrawer || logoutPendingCount !== null || pendingAuthMerge !== null) return;

    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
    if (e.key === '/') {
      e.preventDefault();
      openSearch();
      return;
    }
    if (e.key === 'ArrowLeft') void selectDate(addDays(selectedDate, -1));
    if (e.key === 'ArrowRight') void selectDate(addDays(selectedDate, 1));
    if (e.key.toLowerCase() === 't') void selectDate(today);
  }

  onMount(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let cleanupNetwork: (() => void) | null = null;

    void (async () => {
      storage = await getStorage();
      await syncEngine.init();

      const [savedTheme, savedAutoSave, savedLoggedOut, savedCachedUser] = await Promise.all([
        storage.getMeta('theme'),
        storage.getMeta('autoSave'),
        storage.getMeta('loggedOut'),
        storage.getMeta('cachedUser'),
      ]);

      if (savedTheme === 'dark' || savedTheme === 'light') {
        applyTheme(savedTheme);
      } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        applyTheme('dark');
      }

      if (savedAutoSave === '0') {
        autoSaveEnabled = false;
      } else if (savedAutoSave === '1') {
        autoSaveEnabled = true;
      }

      syncEngine.onStateChange = (info) => {
        syncStatus = info.status;
        pendingCount = info.pendingCount;
        syncError = info.error;
      };
      syncEngine.onDataUpdated = (info) => {
        dayCache.clear();
        markGlobalCacheDirty(Boolean(info?.pulledReminders));
        void refreshCalendarData();
        if (info?.pulledReminders && !isNative) void refreshUpcomingRemindersCache();
      };

      explicitlyLoggedOut = savedLoggedOut === '1';

      // Instant Open: hydrate cached user profile locally before any network call
      if (!explicitlyLoggedOut) {
        const cached = parseCachedUser(savedCachedUser);
        if (cached) {
          user = cached;
          syncEngine.setAuthenticated(true);
        }
      }

      setAuthEventHandlers({
        onSessionExpired: (message) => {
          user = null;
          syncEngine.setAuthenticated(false);
          syncStatus = 'idle';
          syncError = undefined;
          void (async () => {
            await persistCachedUser(null);
            const remaining = (await storage?.countOutbox()) ?? 0;
            if (remaining === 0) {
              await syncEngine.clearAllUserData();
              await resetLocalUiState();
              sessionExpiredNotice =
                'Sesi login berakhir. Data akun telah dibersihkan dari perangkat — login ulang untuk menyinkronkan.';
            } else {
              await syncEngine.clearSyncedUserDataOnly();
              markGlobalCacheDirty(true);
              await Promise.all([refreshCalendarData(), refreshUpcomingRemindersCache()]);
              sessionExpiredNotice = `${message} ${remaining} perubahan lokal belum tersinkron tetap disimpan — login ulang untuk mengunggahnya.`;
            }
          })();
        },
        onRemoteLogout: () => {
          explicitlyLoggedOut = true;
          sessionExpiredNotice = null;
          logoutPendingCount = null;
          user = null;
          syncEngine.setAuthenticated(false);
          syncStatus = 'idle';
          syncError = undefined;
          void (async () => {
            await storage?.setMeta('loggedOut', '1');
            await persistCachedUser(null);
            await syncEngine.clearAllUserData();
            await resetLocalUiState();
            showToast('Anda telah keluar', 'Sesi ditutup dari tab lain · Data akun dibersihkan.');
          })();
        },
      });

      // Render local calendar & today's journal immediately without waiting for network
      await refreshCalendarData();

      // Defer web-only reminder polling cache so startup stays light on Android
      if (!isNative) {
        setTimeout(() => {
          void refreshUpcomingRemindersCache();
        }, 1500);
        timer = setInterval(async () => {
          if (!storage) return;
          if (upcomingRemindersDirty) await refreshUpcomingRemindersCache();
          checkDueWebReminders(upcomingRemindersCache, (r) => {
            activeToast = { title: r.title, body: r.notes || `Pengingat pukul ${formatTime(r.dueTime)}` };
            setTimeout(() => {
              if (activeToast?.title === r.title) activeToast = null;
            }, 8000);
          });
        }, 20_000);
      }

      // Background silent token refresh & sync (never blocks first paint or user input)
      if (navigator.onLine) {
        if (!explicitlyLoggedOut) {
          void restoreSessionIfNeeded();
        }
      } else {
        syncStatus = 'offline';
      }

      // Unified, debounced resume triggers (Web + Capacitor Android)
      const onOnline = () => handleAppResume();
      const onOffline = () => {
        syncStatus = 'offline';
      };
      const onVisibilityChange = () => {
        if (document.visibilityState !== 'visible') return;
        handleAppResume();
      };
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      document.addEventListener('visibilitychange', onVisibilityChange);

      let netHandle: { remove: () => Promise<void> } | null = null;
      let appHandle: { remove: () => Promise<void> } | null = null;
      if (isNative) {
        netHandle = await Network.addListener('networkStatusChange', (status) => {
          if (status.connected) handleAppResume();
          else syncStatus = 'offline';
        });
        appHandle = await CapApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) handleAppResume();
        });
      }

      cleanupNetwork = () => {
        if (resumeDebounceTimer) {
          clearTimeout(resumeDebounceTimer);
          resumeDebounceTimer = null;
        }
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        void netHandle?.remove();
        void appHandle?.remove();
      };
    })();

    return () => {
      if (timer) clearInterval(timer);
      cleanupNetwork?.();
    };
  });
</script>

<svelte:window onkeydown={handleKeydown} onpointerdown={handleWindowPointerDown} />

<div
  class="mx-auto min-h-dvh w-full min-w-0 max-w-6xl overflow-x-clip pb-[max(4rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:pt-6"
>
  <!-- Top Bar -->
  <header class="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-2.5 sm:mb-6 sm:gap-3">
    <div class="flex min-w-0 items-center gap-2.5">
      <div
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
        style="background: var(--ink-primary); color: var(--bg-surface);"
      >
        <BookOpen class="h-4.5 w-4.5" />
      </div>
      <div class="min-w-0">
        <h1 class="font-serif-editorial text-xl font-semibold leading-none" style="color: var(--ink-primary);">
          Journalink
        </h1>
        <p class="mt-0.5 truncate text-[11px]" style="color: var(--ink-muted);">
          Catatan harian & pengingat offline-first
        </p>
      </div>
    </div>

    <div class="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
      <button
        type="button"
        onclick={openSearch}
        title="Cari jurnal, tag, suasana, atau pengingat (Ctrl+K)"
        aria-label="Cari jurnal dan pengingat"
        class="focus-ring inline-flex h-8 w-8 items-center justify-center gap-2 rounded-full border text-xs font-medium transition-colors cursor-pointer sm:h-8 sm:w-auto sm:px-3"
        style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);"
      >
        <Search class="h-3.5 w-3.5 shrink-0" />
        <span class="hidden sm:inline">Cari</span>
        <kbd
          class="hidden rounded border px-1 py-px text-[10px] font-normal leading-none opacity-70 md:inline-block"
          style="border-color: var(--border-hairline); color: var(--ink-muted);"
        >
          Ctrl K
        </kbd>
      </button>

      {#if conflicts.length > 0}
        <button
          type="button"
          onclick={() => (showConflictDrawer = true)}
          title={`${conflicts.length} konflik tersimpan`}
          aria-label={`${conflicts.length} konflik tersimpan`}
          class="focus-ring relative inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-full border text-xs font-medium cursor-pointer sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
          style="border-color: var(--accent-amber); background: var(--accent-amber-soft); color: var(--accent-amber);"
        >
          <AlertTriangle class="h-3.5 w-3.5 shrink-0" />
          <span class="hidden sm:inline">{conflicts.length} konflik</span>
          <span
            class="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none sm:hidden"
            style="background: var(--accent-amber); color: var(--bg-surface);"
          >
            {conflicts.length}
          </span>
        </button>
      {/if}

      <SyncStatusPill
        status={syncStatus}
        {pendingCount}
        isAuthenticated={user !== null}
        errorMessage={syncError}
        onSync={() => void syncEngine.syncNow(user !== null)}
        onAuthClick={() => (showAuthModal = true)}
      />

      <button
        type="button"
        onclick={() => applyTheme(theme === 'light' ? 'dark' : 'light')}
        class="focus-ring flex h-8 w-8 items-center justify-center rounded-full border cursor-pointer"
        style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);"
        aria-label="Ganti tema"
      >
        {#if theme === 'light'}
          <Moon class="h-4 w-4" />
        {:else}
          <Sun class="h-4 w-4" />
        {/if}
      </button>

      {#if user}
        <button
          type="button"
          onclick={() => void handleLogout()}
          disabled={isLoggingOut}
          aria-busy={isLoggingOut}
          class="focus-ring flex h-8 w-8 items-center justify-center rounded-full border cursor-pointer disabled:opacity-60"
          style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-muted);"
          title={`Keluar (${user.email})`}
          aria-label="Keluar"
        >
          {#if isLoggingOut}
            <Spinner class="h-4 w-4" />
          {:else}
            <LogOut class="h-4 w-4" />
          {/if}
        </button>
      {/if}
    </div>
  </header>

  {#if sessionExpiredNotice}
    <div
      role="status"
      aria-live="polite"
      class="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm"
      style="border-color: var(--accent-amber); background: var(--accent-amber-soft); color: var(--ink-primary);"
    >
      <div class="flex items-center gap-2.5">
        <AlertTriangle class="h-4 w-4 shrink-0" style="color: var(--accent-amber);" />
        <span>{sessionExpiredNotice}</span>
      </div>
      <div class="flex items-center gap-2">
        <button
          type="button"
          onclick={() => (showAuthModal = true)}
          class="focus-ring rounded-full px-3 py-1 text-xs font-medium cursor-pointer"
          style="background: var(--ink-primary); color: var(--bg-surface);"
        >
          Login ulang
        </button>
        <button
          type="button"
          onclick={() => (sessionExpiredNotice = null)}
          class="focus-ring rounded-full border px-2.5 py-1 text-xs cursor-pointer"
          style="border-color: var(--border-hairline); color: var(--ink-secondary);"
        >
          Nanti
        </button>
      </div>
    </div>
  {/if}

  <!-- Main Workspace -->
  <div class="grid min-w-0 gap-5 sm:gap-6 lg:grid-cols-[minmax(330px,420px)_1fr]">
    <!-- Calendar Column -->
    <section class="min-w-0 space-y-3">
      <div bind:this={monthPickerContainerEl} class="relative flex min-w-0 items-center justify-between gap-1.5 sm:gap-2">
        <div class="flex min-w-0 items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onclick={() => shiftMonth(-1)}
            class="focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer"
            style="color: var(--ink-secondary);"
            aria-label="Bulan sebelumnya"
          >
            <ChevronLeft class="h-4 w-4" />
          </button>

          <button
            type="button"
            onclick={toggleMonthPicker}
            aria-expanded={showMonthPicker}
            aria-haspopup="dialog"
            title="Klik untuk memilih bulan atau tahun"
            class="focus-ring font-serif-editorial inline-flex min-w-0 items-center justify-center gap-1 rounded-xl px-2 py-1 text-base font-medium transition-colors cursor-pointer sm:px-2.5 sm:text-lg"
            style={showMonthPicker
              ? 'background: var(--bg-subtle); color: var(--ink-primary);'
              : 'color: var(--ink-primary);'}
          >
            <span class="truncate">{MONTH_NAMES_ID[viewMonth]} <span class="tabular-nums">{viewYear}</span></span>
            <ChevronDown
              class={`h-4 w-4 shrink-0 transition-transform ${showMonthPicker ? 'rotate-180' : ''}`}
              style="color: var(--ink-muted);"
            />
          </button>

          <button
            type="button"
            onclick={() => shiftMonth(1)}
            class="focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer"
            style="color: var(--ink-secondary);"
            aria-label="Bulan berikutnya"
          >
            <ChevronRight class="h-4 w-4" />
          </button>
        </div>

        {#if showMonthPicker}
          {#await import('./components/MonthYearPicker.svelte') then { default: MonthYearPicker }}
            <MonthYearPicker
              {viewYear}
              {viewMonth}
              {today}
              activity={activityIndex}
              onSelectMonth={handleSelectMonthYear}
              onClose={() => (showMonthPicker = false)}
            />
          {/await}
        {/if}

        <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onclick={() => selectDate(today)}
            title="Kembali ke Hari Ini"
            aria-label="Hari Ini"
            class="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border text-xs font-medium cursor-pointer sm:h-auto sm:w-auto sm:px-2.5 sm:py-1"
            style="border-color: var(--border-hairline); color: var(--ink-secondary);"
          >
            <CalendarCheck class="h-3.5 w-3.5 sm:hidden" />
            <span class="hidden sm:inline">Hari Ini</span>
          </button>
          <button
            type="button"
            onclick={() => (showMobileMonth = !showMobileMonth)}
            class="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium lg:hidden cursor-pointer"
            style="border-color: var(--border-hairline); color: var(--ink-secondary);"
          >
            <CalendarIcon class="h-3.5 w-3.5" />
            <span>{showMobileMonth ? 'Ringkas' : 'Bulan'}</span>
          </button>
        </div>
      </div>

      <!-- Mobile Week Strip -->
      <div class="lg:hidden">
        {#if showMobileMonth}
          <MonthGrid
            year={viewYear}
            monthIndex={viewMonth}
            {selectedDate}
            {today}
            indicators={monthIndicators}
            onSelectDate={selectDate}
          />
        {:else}
          <WeekStrip
            {selectedDate}
            {today}
            hasActivity={(d) => Boolean(monthIndicators[d]?.hasJournal || monthIndicators[d]?.reminderCount)}
            onSelectDate={selectDate}
          />
        {/if}
      </div>

      <!-- Desktop Month Grid -->
      <div class="hidden lg:block">
        <MonthGrid
          year={viewYear}
          monthIndex={viewMonth}
          {selectedDate}
          {today}
          indicators={monthIndicators}
          onSelectDate={selectDate}
        />
      </div>
    </section>

    <!-- Day Detail Panel -->
    <main class="paper-card min-w-0 space-y-5 rounded-2xl p-4 sm:space-y-6 sm:p-7">
      <div class="flex min-w-0 flex-wrap items-baseline justify-between gap-2 border-b pb-4" style="border-color: var(--border-hairline);">
        <div class="min-w-0">
          <p class="text-[11px] font-semibold tracking-wider uppercase" style="color: var(--accent-terracotta);">
            {selectedDate === today ? 'Hari Ini' : 'Tanggal Terpilih'}
          </p>
          <h2 class="font-serif-editorial mt-1 text-2xl font-medium [overflow-wrap:anywhere] sm:text-3xl" style="color: var(--ink-primary);">
            {formatLongDateId(selectedDate)}
          </h2>
        </div>
        <span class="tabular-nums shrink-0 text-xs" style="color: var(--ink-muted);">
          {formatDisplayDate(selectedDate)}
        </span>
      </div>

      <JournalEditor
        bind:this={journalEditorRef}
        localDate={selectedDate}
        entry={currentJournal}
        {autoSaveEnabled}
        onToggleAutoSave={handleToggleAutoSave}
        onSave={handleSaveJournal}
        onDelete={handleDeleteJournal}
        onFlushSync={() => void syncEngine.flushSyncNow()}
      />

      <ReminderList
        localDate={selectedDate}
        reminders={currentReminders}
        {highlightedReminderId}
        onAdd={handleAddReminder}
        onUpdate={handleUpdateReminder}
        onToggleComplete={handleToggleReminder}
        onDelete={handleDeleteReminder}
      />
    </main>
  </div>
</div>

<!-- In-app Reminder Toast -->
{#if activeToast}
  <div
    class="fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 rounded-2xl border p-4 shadow-lg sm:inset-x-auto sm:right-4 sm:max-w-sm"
    style="background: var(--bg-surface); border-color: var(--accent-terracotta);"
  >
    <div class="flex min-w-0 items-start gap-3">
      <Bell class="mt-0.5 h-4 w-4 shrink-0" style="color: var(--accent-terracotta);" />
      <div class="min-w-0">
        <p class="text-sm font-semibold [overflow-wrap:anywhere]" style="color: var(--ink-primary);">{activeToast.title}</p>
        <p class="mt-0.5 text-xs [overflow-wrap:anywhere]" style="color: var(--ink-secondary);">{activeToast.body}</p>
      </div>
    </div>
  </div>
{/if}

{#if showAuthModal}
  {#await import('./components/AuthModal.svelte') then { default: AuthModal }}
    <AuthModal
      onLogin={handleLogin}
      onRegister={handleRegister}
      onClose={() => (showAuthModal = false)}
    />
  {/await}
{/if}

{#if showConflictDrawer}
  {#await import('./components/ConflictDrawer.svelte') then { default: ConflictDrawer }}
    <ConflictDrawer
      {conflicts}
      onRestore={handleRestoreConflict}
      onDismiss={handleDismissConflict}
      onClose={() => (showConflictDrawer = false)}
    />
  {/await}
{/if}

{#if showSearchModal}
  {#await import('./components/SearchModal.svelte') then { default: SearchModal }}
    <SearchModal
      journals={allJournals}
      reminders={allReminders}
      precomputedIndex={cachedSearchIndex}
      {today}
      isLoading={isLoadingGlobalData}
      onSelect={(item) => void handleSelectSearchResult(item)}
      onClose={() => (showSearchModal = false)}
    />
  {/await}
{/if}

{#if logoutPendingCount !== null}
  <ConfirmActionModal
    title="Perubahan belum tersinkron"
    description={`Ada ${logoutPendingCount} perubahan lokal yang belum terkirim ke server. Jika Anda keluar sekarang, perubahan tersebut akan dihapus dari perangkat ini.`}
    tone="warning"
    confirmLabel="Tetap keluar & hapus"
    confirmVariant="danger"
    cancelLabel="Batal"
    cancelVariant="secondary"
    busy={isLoggingOut}
    onConfirm={confirmForceLogout}
    onCancel={() => {
      logoutPendingCount = null;
    }}
    onClose={() => {
      logoutPendingCount = null;
    }}
  />
{/if}

{#if pendingAuthMerge !== null}
  <ConfirmActionModal
    title="Ditemukan data lokal di perangkat"
    description={pendingAuthMerge.journalCount === 0 && pendingAuthMerge.reminderCount === 0
      ? `Ada ${pendingAuthMerge.pendingCount} perubahan sinkronisasi lokal yang belum terkirim. Gabungkan ke akun ${pendingAuthMerge.user.email} atau hapus data lokal?`
      : `Ada ${pendingAuthMerge.journalCount} catatan dan ${pendingAuthMerge.reminderCount} pengingat yang tersimpan secara lokal. Gabungkan ke akun ${pendingAuthMerge.user.email} atau hapus data lokal?`}
    tone="info"
    confirmLabel="Gabungkan ke akun ini"
    confirmVariant="primary"
    cancelLabel="Hapus data lokal"
    cancelVariant="danger-outline"
    busy={isProcessingAuthMerge}
    onConfirm={() => resolveAuthMerge('merge')}
    onCancel={() => resolveAuthMerge('discard')}
  />
{/if}

{#if pendingDateSwitch !== null}
  <div
    role="dialog"
    aria-modal="true"
    aria-labelledby="unsaved-switch-title"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
  >
    <div class="paper-card w-full max-w-md rounded-2xl p-5">
      <h2
        id="unsaved-switch-title"
        class="font-serif-editorial text-xl font-medium"
        style="color: var(--ink-primary);"
      >
        Ada perubahan belum disimpan
      </h2>
      <p class="mt-2 text-sm leading-relaxed" style="color: var(--ink-secondary);">
        Auto-save sedang nonaktif. Mau simpan perubahan tanggal
        <span class="tabular-nums font-medium">{formatDisplayDate(selectedDate)}</span>
        sebelum pindah ke
        <span class="tabular-nums font-medium">{formatDisplayDate(pendingDateSwitch)}</span>?
      </p>
      <div class="mt-5 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onclick={cancelDateSwitch}
          class="focus-ring rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer"
          style="border-color: var(--border-hairline); color: var(--ink-secondary);"
        >
          Batal
        </button>
        <button
          type="button"
          onclick={() => void confirmDiscardAndSwitch()}
          class="focus-ring rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer"
          style="border-color: var(--accent-terracotta); color: var(--accent-terracotta);"
        >
          Buang Perubahan
        </button>
        <button
          type="button"
          onclick={() => void confirmSaveAndSwitch()}
          class="focus-ring rounded-xl px-3.5 py-1.5 text-xs font-medium cursor-pointer"
          style="background: var(--ink-primary); color: var(--bg-surface);"
        >
          Simpan &amp; Pindah
        </button>
      </div>
    </div>
  </div>
{/if}

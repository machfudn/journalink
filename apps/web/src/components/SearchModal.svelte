<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { JournalEntry, Mood, Reminder } from '@journalink/shared';
  import {
    Bell,
    BookOpen,
    Calendar,
    CheckCircle2,
    RotateCcw,
    Search,
    Sparkles,
    Tag,
    X,
  } from 'lucide-svelte';
  import {
    MONTH_NAMES_ID,
    formatDisplayDate,
    formatTime,
    parseLocalDate,
  } from '../lib/date.js';
  import { MOOD_OPTIONS, getMoodLabel } from '../lib/moods.js';
  import {
    MONTH_NAMES_SHORT_ID,
    buildSearchIndex,
    formatMonthYearFilterLabel,
    hasActiveSearch,
    parseSearchQuery,
    searchIndexedItems,
    type SearchFilters,
    type SearchIndex,
    type SearchResultItem,
    type SearchTypeFilter,
  } from '../lib/search.js';

  interface Props {
    journals: JournalEntry[];
    reminders: Reminder[];
    precomputedIndex?: SearchIndex | null;
    today: string;
    isLoading?: boolean;
    onSelect: (item: SearchResultItem) => void;
    onClose: () => void;
  }

  let {
    journals,
    reminders,
    precomputedIndex = null,
    today,
    isLoading = false,
    onSelect,
    onClose,
  }: Props = $props();

  const VISIBLE_STEP = 50;

  let inputEl = $state<HTMLInputElement | null>(null);
  let resultsContainerEl = $state<HTMLDivElement | null>(null);

  let query = $state('');
  let debouncedQuery = $state('');
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let visibleLimit = $state(VISIBLE_STEP);

  let typeFilter = $state<SearchTypeFilter>('all');
  let moodFilter = $state<Mood | null>(null);
  let tagFilter = $state<string | null>(null);
  let monthFilter = $state<number | null>(null);
  let yearFilter = $state<number | null>(null);
  let activePanel = $state<'none' | 'mood' | 'tag' | 'date'>('none');
  let activeIndex = $state(0);

  const todayDate = $derived(parseLocalDate(today));
  const currentYear = $derived(todayDate.getFullYear());
  const currentMonth = $derived(todayDate.getMonth());

  const filters = $derived<SearchFilters>({
    type: typeFilter,
    mood: moodFilter,
    tag: tagFilter,
    month: monthFilter,
    year: yearFilter,
  });

  const searchIndex = $derived(precomputedIndex ?? buildSearchIndex(journals, reminders));
  const isSearching = $derived(hasActiveSearch(debouncedQuery, filters));
  const parsed = $derived(parseSearchQuery(debouncedQuery));
  const availableTags = $derived(searchIndex.tags);

  const availableYears = $derived.by(() => {
    const set = new Set<number>([currentYear, ...searchIndex.years]);
    return Array.from(set).sort((a, b) => b - a);
  });

  const searchOutput = $derived(
    isSearching
      ? searchIndexedItems(searchIndex, debouncedQuery, filters, visibleLimit)
      : { items: searchIndex.recent, total: searchIndex.recent.length },
  );

  const displayedItems = $derived(searchOutput.items);
  const totalResults = $derived(searchOutput.total);

  const monthYearLabel = $derived(formatMonthYearFilterLabel(monthFilter, yearFilter));

  $effect(() => {
    const next = query;
    if (debounceTimer) clearTimeout(debounceTimer);
    if (!next.trim()) {
      debouncedQuery = '';
      visibleLimit = VISIBLE_STEP;
      return;
    }
    debounceTimer = setTimeout(() => {
      debouncedQuery = next;
      visibleLimit = VISIBLE_STEP;
      activeIndex = 0;
    }, 120);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  });

  $effect(() => {
    typeFilter;
    moodFilter;
    tagFilter;
    monthFilter;
    yearFilter;
    visibleLimit = VISIBLE_STEP;
  });

  $effect(() => {
    displayedItems.length;
    if (activeIndex >= displayedItems.length) {
      activeIndex = Math.max(0, displayedItems.length - 1);
    }
  });

  onMount(() => {
    void tick().then(() => {
      inputEl?.focus();
    });
  });

  function resetAll() {
    query = '';
    debouncedQuery = '';
    visibleLimit = VISIBLE_STEP;
    typeFilter = 'all';
    moodFilter = null;
    tagFilter = null;
    monthFilter = null;
    yearFilter = null;
    activePanel = 'none';
    activeIndex = 0;
    inputEl?.focus();
  }

  function applyQuickThisMonth() {
    monthFilter = currentMonth;
    yearFilter = currentYear;
    activePanel = 'none';
    activeIndex = 0;
  }

  function applyQuickThisYear() {
    monthFilter = null;
    yearFilter = currentYear;
    activePanel = 'none';
    activeIndex = 0;
  }

  function togglePanel(panel: 'mood' | 'tag' | 'date') {
    activePanel = activePanel === panel ? 'none' : panel;
  }

  function scrollActiveIntoView() {
    void tick().then(() => {
      const el = resultsContainerEl?.querySelector(`[data-result-index="${activeIndex}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === 'ArrowDown') {
      if (displayedItems.length === 0) return;
      e.preventDefault();
      activeIndex = (activeIndex + 1) % displayedItems.length;
      scrollActiveIntoView();
      return;
    }

    if (e.key === 'ArrowUp') {
      if (displayedItems.length === 0) return;
      e.preventDefault();
      activeIndex = (activeIndex - 1 + displayedItems.length) % displayedItems.length;
      scrollActiveIntoView();
      return;
    }

    if (e.key === 'Enter' && displayedItems.length > 0) {
      e.preventDefault();
      const target = displayedItems[activeIndex];
      if (target) onSelect(target);
    }
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) onClose();
  }
</script>

<div
  role="presentation"
  onclick={handleBackdropClick}
  onkeydown={handleKeydown}
  class="fixed inset-0 z-50 flex items-start justify-center px-3 pt-4 pb-6 sm:px-6 sm:pt-[10vh]"
  style="background: rgba(20, 19, 17, 0.45); backdrop-filter: blur(2px);"
>
  <div
    role="dialog"
    aria-modal="true"
    aria-label="Pencarian Journalink"
    class="paper-card flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl"
    style="box-shadow: 0 20px 60px rgba(20, 19, 17, 0.25);"
  >
    <!-- Search Input Bar -->
    <div
      class="flex items-center gap-3 border-b px-4 py-3.5"
      style="border-color: var(--border-hairline);"
    >
      <Search class="h-4.5 w-4.5 shrink-0" style="color: var(--accent-terracotta);" />
      <input
        bind:this={inputEl}
        type="text"
        bind:value={query}
        oninput={() => (activeIndex = 0)}
        placeholder="Cari judul, isi, #tag, desember, 2026, tenang, pengingat…"
        aria-label="Kata kunci pencarian"
        class="w-full bg-transparent text-sm outline-none placeholder:opacity-55 sm:text-[15px]"
        style="color: var(--ink-primary);"
      />
      {#if query}
        <button
          type="button"
          onclick={() => {
            query = '';
            activeIndex = 0;
            inputEl?.focus();
          }}
          aria-label="Hapus kata kunci"
          class="focus-ring flex h-7 w-7 shrink-0 items-center justify-center rounded-lg cursor-pointer"
          style="color: var(--ink-muted); background: var(--bg-subtle);"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      {/if}
      <button
        type="button"
        onclick={onClose}
        aria-label="Tutup pencarian"
        class="focus-ring hidden shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer sm:inline-flex"
        style="border-color: var(--border-hairline); color: var(--ink-muted);"
      >
        Esc
      </button>
      <button
        type="button"
        onclick={onClose}
        aria-label="Tutup pencarian"
        class="focus-ring flex h-7 w-7 shrink-0 items-center justify-center rounded-lg cursor-pointer sm:hidden"
        style="color: var(--ink-secondary);"
      >
        <X class="h-4 w-4" />
      </button>
    </div>

    <!-- Filter Controls Row -->
    <div
      class="space-y-2 border-b px-4 py-2.5"
      style="border-color: var(--border-hairline); background: var(--bg-subtle);"
    >
      <div class="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5">
        <!-- Type Filters -->
        {#each [
          { key: 'all', label: 'Semua' },
          { key: 'journal', label: 'Jurnal' },
          { key: 'reminder', label: 'Pengingat' },
        ] as opt (opt.key)}
          <button
            type="button"
            onclick={() => {
              typeFilter = opt.key as SearchTypeFilter;
              activeIndex = 0;
            }}
            class="focus-ring shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer"
            style={typeFilter === opt.key
              ? 'background: var(--ink-primary); color: var(--bg-surface); border-color: var(--ink-primary);'
              : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
          >
            {opt.label}
          </button>
        {/each}

        <span class="mx-0.5 h-4 w-px shrink-0" style="background: var(--border-hairline);"></span>

        <!-- Mood Toggle -->
        <button
          type="button"
          onclick={() => togglePanel('mood')}
          class="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer"
          style={moodFilter || activePanel === 'mood'
            ? 'background: var(--accent-sage-soft); color: var(--accent-sage); border-color: var(--accent-sage);'
            : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
        >
          <Sparkles class="h-3 w-3" />
          <span>{moodFilter ? getMoodLabel(moodFilter) : 'Suasana'}</span>
        </button>

        <!-- Tag Toggle -->
        <button
          type="button"
          onclick={() => togglePanel('tag')}
          class="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer"
          style={tagFilter || activePanel === 'tag'
            ? 'background: var(--accent-amber-soft); color: var(--accent-amber); border-color: var(--accent-amber);'
            : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
        >
          <Tag class="h-3 w-3" />
          <span>{tagFilter ? `#${tagFilter}` : 'Tag'}</span>
        </button>

        <!-- Month/Year Toggle -->
        <button
          type="button"
          onclick={() => togglePanel('date')}
          class="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer"
          style={monthYearLabel || activePanel === 'date'
            ? 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta); border-color: var(--accent-terracotta);'
            : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
        >
          <Calendar class="h-3 w-3" />
          <span>{monthYearLabel || 'Bulan / Tahun'}</span>
        </button>

        {#if isSearching}
          <button
            type="button"
            onclick={resetAll}
            class="focus-ring ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium cursor-pointer"
            style="color: var(--ink-muted);"
          >
            <RotateCcw class="h-3 w-3" />
            <span>Reset</span>
          </button>
        {/if}
      </div>

      <!-- Expanded Filter Sub-panel -->
      {#if activePanel === 'mood'}
        <div class="flex flex-wrap gap-1.5 pt-1">
          {#each MOOD_OPTIONS as m (m.key)}
            <button
              type="button"
              onclick={() => {
                moodFilter = moodFilter === m.key ? null : m.key;
                activeIndex = 0;
              }}
              class="focus-ring rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer"
              style={moodFilter === m.key
                ? 'background: var(--accent-sage); color: #fff; border-color: var(--accent-sage);'
                : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
            >
              {m.label}
            </button>
          {/each}
        </div>
      {:else if activePanel === 'tag'}
        <div class="flex flex-wrap gap-1.5 pt-1">
          {#if availableTags.length === 0}
            <p class="text-[11px]" style="color: var(--ink-muted);">Belum ada tag yang tersimpan di jurnal.</p>
          {:else}
            {#each availableTags as t (t.tag)}
              <button
                type="button"
                onclick={() => {
                  tagFilter = tagFilter === t.tag ? null : t.tag;
                  activeIndex = 0;
                }}
                class="focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                style={tagFilter === t.tag
                  ? 'background: var(--ink-primary); color: var(--bg-surface); border-color: var(--ink-primary);'
                  : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
              >
                <span>#{t.tag}</span>
                <span class="tabular-nums opacity-65">{t.count}</span>
              </button>
            {/each}
          {/if}
        </div>
      {:else if activePanel === 'date'}
        <div class="space-y-2 pt-1">
          <!-- Years -->
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[10px] font-semibold uppercase tracking-wide" style="color: var(--ink-muted);">Tahun</span>
            {#each availableYears as y (y)}
              <button
                type="button"
                onclick={() => {
                  yearFilter = yearFilter === y ? null : y;
                  activeIndex = 0;
                }}
                class="focus-ring tabular-nums rounded-lg border px-2 py-0.5 text-[11px] font-medium cursor-pointer"
                style={yearFilter === y
                  ? 'background: var(--accent-terracotta); color: #fff; border-color: var(--accent-terracotta);'
                  : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
              >
                {y}
              </button>
            {/each}
          </div>
          <!-- Months -->
          <div class="grid grid-cols-6 gap-1 sm:grid-cols-12">
            {#each MONTH_NAMES_SHORT_ID as mShort, idx (mShort)}
              <button
                type="button"
                title={MONTH_NAMES_ID[idx]}
                onclick={() => {
                  monthFilter = monthFilter === idx ? null : idx;
                  activeIndex = 0;
                }}
                class="focus-ring rounded-lg border py-1 text-[11px] font-medium cursor-pointer"
                style={monthFilter === idx
                  ? 'background: var(--ink-primary); color: var(--bg-surface); border-color: var(--ink-primary);'
                  : 'background: var(--bg-surface); color: var(--ink-secondary); border-color: var(--border-hairline);'}
              >
                {mShort}
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <!-- Active Filter / Smart Query Detection Pills -->
      {#if moodFilter || tagFilter || monthYearLabel || parsed.exactDate || parsed.month !== null || parsed.year !== null || parsed.moods.length > 0 || parsed.tags.length > 0}
        <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
          {#if moodFilter}
            <button
              type="button"
              onclick={() => (moodFilter = null)}
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium cursor-pointer"
              style="background: var(--accent-sage-soft); color: var(--accent-sage);"
            >
              Suasana: {getMoodLabel(moodFilter)}
              <X class="h-2.5 w-2.5" />
            </button>
          {/if}
          {#if tagFilter}
            <button
              type="button"
              onclick={() => (tagFilter = null)}
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium cursor-pointer"
              style="background: var(--accent-amber-soft); color: var(--accent-amber);"
            >
              Tag: #{tagFilter}
              <X class="h-2.5 w-2.5" />
            </button>
          {/if}
          {#if monthYearLabel}
            <button
              type="button"
              onclick={() => {
                monthFilter = null;
                yearFilter = null;
              }}
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium cursor-pointer"
              style="background: var(--accent-terracotta-soft); color: var(--accent-terracotta);"
            >
              Periode: {monthYearLabel}
              <X class="h-2.5 w-2.5" />
            </button>
          {/if}
          {#if parsed.exactDate}
            <span class="rounded-full px-2 py-0.5 text-[10px] font-medium" style="background: var(--bg-surface); color: var(--ink-secondary);">
              Tanggal: {formatDisplayDate(parsed.exactDate)}
            </span>
          {:else}
            {#if parsed.month !== null && monthFilter === null}
              <span class="rounded-full px-2 py-0.5 text-[10px] font-medium" style="background: var(--bg-surface); color: var(--ink-secondary);">
                Bulan: {MONTH_NAMES_ID[parsed.month]}
              </span>
            {/if}
            {#if parsed.year !== null && yearFilter === null}
              <span class="rounded-full px-2 py-0.5 text-[10px] font-medium" style="background: var(--bg-surface); color: var(--ink-secondary);">
                Tahun: {parsed.year}
              </span>
            {/if}
          {/if}
          {#each parsed.moods as pm (pm)}
            <span class="rounded-full px-2 py-0.5 text-[10px] font-medium" style="background: var(--bg-surface); color: var(--ink-secondary);">
              Suasana: {getMoodLabel(pm)}
            </span>
          {/each}
          {#each parsed.tags as pt (pt)}
            <span class="rounded-full px-2 py-0.5 text-[10px] font-medium" style="background: var(--bg-surface); color: var(--ink-secondary);">
              #{pt}
            </span>
          {/each}
        </div>
      {/if}
    </div>

    <!-- Scrollable Results Area -->
    <div bind:this={resultsContainerEl} class="flex-1 overflow-y-auto px-3 py-3 sm:px-4">
      {#if !isSearching}
        <!-- Zero-Query Quick Access -->
        <div class="mb-4 space-y-2.5">
          <p class="px-1 text-[11px] font-semibold uppercase tracking-wider" style="color: var(--ink-muted);">
            Akses Cepat
          </p>
          <div class="flex flex-wrap gap-1.5 px-1">
            <button
              type="button"
              onclick={applyQuickThisMonth}
              class="focus-ring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer"
              style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
            >
              <Calendar class="h-3 w-3" style="color: var(--accent-terracotta);" />
              Bulan ini ({MONTH_NAMES_ID[currentMonth]})
            </button>
            <button
              type="button"
              onclick={applyQuickThisYear}
              class="focus-ring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer"
              style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
            >
              Tahun {currentYear}
            </button>
            {#each MOOD_OPTIONS.slice(0, 4) as m (m.key)}
              <button
                type="button"
                onclick={() => {
                  moodFilter = m.key;
                  activeIndex = 0;
                }}
                class="focus-ring rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer"
                style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);"
              >
                {m.label}
              </button>
            {/each}
            {#each availableTags.slice(0, 4) as t (t.tag)}
              <button
                type="button"
                onclick={() => {
                  tagFilter = t.tag;
                  activeIndex = 0;
                }}
                class="focus-ring rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer"
                style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);"
              >
                #{t.tag}
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <div class="mb-2 flex items-center justify-between px-1">
        <p class="text-[11px] font-semibold uppercase tracking-wider" style="color: var(--ink-muted);">
          {#if isLoading}
            Memuat data pencarian…
          {:else if isSearching}
            Hasil Pencarian ({totalResults})
          {:else}
            Terbaru
          {/if}
        </p>
      </div>

      {#if displayedItems.length === 0}
        <div class="flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-10 text-center" style="border-color: var(--border-hairline);">
          <Search class="mb-2 h-6 w-6 opacity-40" style="color: var(--ink-muted);" />
          <p class="text-sm font-medium" style="color: var(--ink-primary);">
            {isSearching ? 'Tidak ada hasil yang cocok' : 'Belum ada jurnal atau pengingat'}
          </p>
          <p class="mt-1 max-w-sm text-xs" style="color: var(--ink-muted);">
            {isSearching
              ? 'Coba kata kunci lain, nama bulan seperti "Desember", tahun, suasana, atau #tag.'
              : 'Mulai tulis catatan harian atau tambahkan pengingat pada kalender.'}
          </p>
          {#if isSearching}
            <button
              type="button"
              onclick={resetAll}
              class="focus-ring mt-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium cursor-pointer"
              style="border-color: var(--border-hairline); background: var(--bg-subtle); color: var(--ink-primary);"
            >
              <RotateCcw class="h-3 w-3" />
              Reset filter
            </button>
          {/if}
        </div>
      {:else}
        <ul class="space-y-1.5">
          {#each displayedItems as item, idx (`${item.type}-${item.id}`)}
            <li>
              <button
                type="button"
                data-result-index={idx}
                onmouseenter={() => (activeIndex = idx)}
                onclick={() => onSelect(item)}
                class="focus-ring flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer"
                style={idx === activeIndex
                  ? 'background: var(--bg-subtle); border-color: var(--border-hairline);'
                  : 'background: transparent; border-color: transparent;'}
              >
                <span
                  class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                  style={item.type === 'journal'
                    ? 'background: var(--accent-sage-soft); color: var(--accent-sage);'
                    : 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta);'}
                >
                  {#if item.type === 'journal'}
                    <BookOpen class="h-4 w-4" />
                  {:else if item.completedAt}
                    <CheckCircle2 class="h-4 w-4" />
                  {:else}
                    <Bell class="h-4 w-4" />
                  {/if}
                </span>

                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <p
                      class="truncate text-sm font-medium"
                      style={`color: var(--ink-primary); ${item.completedAt ? 'text-decoration: line-through; opacity: 0.7;' : ''}`}
                    >
                      {item.title}
                    </p>
                    <span class="tabular-nums shrink-0 text-[11px]" style="color: var(--ink-muted);">
                      {formatDisplayDate(item.localDate)}
                      {#if item.dueTime}
                        · {formatTime(item.dueTime)}
                      {/if}
                    </span>
                  </div>

                  {#if item.snippet}
                    <p class="mt-0.5 line-clamp-2 text-xs leading-relaxed" style="color: var(--ink-secondary);">
                      {item.snippet}
                    </p>
                  {/if}

                  <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      class="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                      style={item.type === 'journal'
                        ? 'background: var(--accent-sage-soft); color: var(--accent-sage);'
                        : 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta);'}
                    >
                      {item.type === 'journal' ? 'Jurnal' : item.completedAt ? 'Pengingat · Selesai' : 'Pengingat'}
                    </span>

                    {#if item.mood}
                      <span
                        class="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                        style="background: var(--bg-surface); color: var(--ink-secondary); border: 1px solid var(--border-hairline);"
                      >
                        {getMoodLabel(item.mood)}
                      </span>
                    {/if}

                    {#each item.tags.slice(0, 3) as tag (tag)}
                      <span
                        class="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                        style="background: var(--bg-surface); color: var(--ink-muted); border: 1px solid var(--border-hairline);"
                      >
                        #{tag}
                      </span>
                    {/each}
                    {#if item.tags.length > 3}
                      <span class="text-[10px]" style="color: var(--ink-muted);">
                        +{item.tags.length - 3}
                      </span>
                    {/if}
                  </div>
                </div>
              </button>
            </li>
          {/each}
        </ul>
        {#if isSearching && totalResults > displayedItems.length}
          <div class="mt-3 flex justify-center">
            <button
              type="button"
              onclick={() => (visibleLimit += VISIBLE_STEP)}
              class="focus-ring rounded-full border px-4 py-1.5 text-xs font-medium cursor-pointer"
              style="border-color: var(--border-hairline); background: var(--bg-subtle); color: var(--ink-primary);"
            >
              Muat lebih banyak (sisa {totalResults - displayedItems.length})
            </button>
          </div>
        {/if}
      {/if}
    </div>

    <!-- Footer Hints -->
    <div
      class="hidden items-center justify-between border-t px-4 py-2 text-[11px] sm:flex"
      style="border-color: var(--border-hairline); color: var(--ink-muted); background: var(--bg-subtle);"
    >
      <div class="flex items-center gap-3">
        <span><kbd class="rounded border px-1 py-0.5 text-[10px]" style="border-color: var(--border-hairline); background: var(--bg-surface);">↑</kbd> <kbd class="rounded border px-1 py-0.5 text-[10px]" style="border-color: var(--border-hairline); background: var(--bg-surface);">↓</kbd> navigasi</span>
        <span><kbd class="rounded border px-1 py-0.5 text-[10px]" style="border-color: var(--border-hairline); background: var(--bg-surface);">Enter</kbd> buka</span>
        <span><kbd class="rounded border px-1 py-0.5 text-[10px]" style="border-color: var(--border-hairline); background: var(--bg-surface);">Esc</kbd> tutup</span>
      </div>
      <span>Cari lokal • offline-first</span>
    </div>
  </div>
</div>

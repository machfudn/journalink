<script lang="ts">
  import { ChevronLeft, ChevronRight } from 'lucide-svelte';
  import { MONTH_NAMES_ID, parseLocalDate } from '../lib/date.js';
  import type { ActivityIndex } from '../lib/search.js';

  interface Props {
    viewYear: number;
    viewMonth: number;
    today: string;
    activity: ActivityIndex;
    onSelectMonth: (year: number, monthIndex: number) => void;
    onClose: () => void;
  }

  let { viewYear, viewMonth, today, activity, onSelectMonth, onClose }: Props = $props();

  let mode = $state<'months' | 'years'>('months');
  let draftYear = $state(2026);
  let yearPageStart = $state(2016);

  $effect(() => {
    draftYear = viewYear;
    yearPageStart = Math.floor(viewYear / 12) * 12;
  });

  const todayDate = $derived(parseLocalDate(today));
  const currentYear = $derived(todayDate.getFullYear());
  const currentMonth = $derived(todayDate.getMonth());
  const yearRange = $derived(Array.from({ length: 12 }, (_, i) => yearPageStart + i));

  function getMonthKey(year: number, monthIndex: number): string {
    return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}`;
  }

  function handlePrev() {
    if (mode === 'months') {
      draftYear -= 1;
    } else {
      yearPageStart -= 12;
    }
  }

  function handleNext() {
    if (mode === 'months') {
      draftYear += 1;
    } else {
      yearPageStart += 12;
    }
  }

  function toggleMode() {
    if (mode === 'months') {
      yearPageStart = Math.floor(draftYear / 12) * 12;
      mode = 'years';
    } else {
      mode = 'months';
    }
  }

  function pickYear(y: number) {
    draftYear = y;
    mode = 'months';
  }

  function pickTodayMonth() {
    onSelectMonth(currentYear, currentMonth);
    onClose();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  role="dialog"
  aria-label={mode === 'months' ? 'Pilih bulan dan tahun' : 'Pilih tahun'}
  class="paper-card absolute left-0 right-0 top-full z-30 mt-2 w-full rounded-2xl p-3 sm:right-auto sm:w-[328px] sm:p-3.5"
  style="box-shadow: 0 12px 36px rgba(31, 28, 24, 0.14);"
>
  <!-- Picker Header -->
  <div class="mb-3 flex items-center justify-between gap-2">
    <button
      type="button"
      onclick={handlePrev}
      aria-label={mode === 'months' ? 'Tahun sebelumnya' : '12 tahun sebelumnya'}
      class="focus-ring flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer"
      style="color: var(--ink-secondary);"
    >
      <ChevronLeft class="h-4 w-4" />
    </button>

    <button
      type="button"
      onclick={toggleMode}
      class="focus-ring font-serif-editorial rounded-lg px-3 py-1 text-base font-semibold transition-colors cursor-pointer hover:opacity-80"
      style="color: var(--ink-primary); background: var(--bg-subtle);"
      title={mode === 'months' ? 'Klik untuk memilih tahun' : 'Kembali ke pilihan bulan'}
    >
      {#if mode === 'months'}
        <span class="tabular-nums">{draftYear}</span>
      {:else}
        <span class="tabular-nums">{yearPageStart} – {yearPageStart + 11}</span>
      {/if}
    </button>

    <button
      type="button"
      onclick={handleNext}
      aria-label={mode === 'months' ? 'Tahun berikutnya' : '12 tahun berikutnya'}
      class="focus-ring flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer"
      style="color: var(--ink-secondary);"
    >
      <ChevronRight class="h-4 w-4" />
    </button>
  </div>

  {#if mode === 'months'}
    <!-- Jan - Dec Grid -->
    <div class="grid grid-cols-3 gap-1.5">
      {#each MONTH_NAMES_ID as monthName, idx (monthName)}
        <button
          type="button"
          onclick={() => {
            onSelectMonth(draftYear, idx);
            onClose();
          }}
          aria-pressed={draftYear === viewYear && idx === viewMonth}
          class="focus-ring flex h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-1 text-xs font-medium transition-all cursor-pointer"
          style={draftYear === viewYear && idx === viewMonth
            ? 'background: var(--ink-primary); color: var(--bg-surface); border-color: var(--ink-primary);'
            : draftYear === currentYear && idx === currentMonth
              ? 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta); border-color: var(--accent-terracotta);'
              : 'background: transparent; color: var(--ink-primary); border-color: transparent;'}
        >
          <span class="truncate">{monthName}</span>
          <span class="flex h-1.5 items-center gap-1">
            {#if activity.byYearMonth[getMonthKey(draftYear, idx)]?.hasJournal}
              <span
                class="h-1.5 w-1.5 rounded-full"
                style={draftYear === viewYear && idx === viewMonth ? 'background: var(--bg-surface);' : 'background: var(--accent-sage);'}
                title="Ada catatan jurnal"
              ></span>
            {/if}
            {#if (activity.byYearMonth[getMonthKey(draftYear, idx)]?.reminderCount ?? 0) > 0}
              <span
                class="h-1.5 w-1.5 rounded-full"
                style="background: var(--accent-terracotta);"
                title={`${activity.byYearMonth[getMonthKey(draftYear, idx)]?.reminderCount ?? 0} pengingat`}
              ></span>
            {/if}
          </span>
        </button>
      {/each}
    </div>
  {:else}
    <!-- 12-Year Grid -->
    <div class="grid grid-cols-3 gap-1.5">
      {#each yearRange as y (y)}
        <button
          type="button"
          onclick={() => pickYear(y)}
          aria-pressed={y === draftYear}
          class="focus-ring tabular-nums flex h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border text-sm font-medium transition-all cursor-pointer"
          style={y === draftYear
            ? 'background: var(--ink-primary); color: var(--bg-surface); border-color: var(--ink-primary);'
            : y === currentYear
              ? 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta); border-color: var(--accent-terracotta);'
              : 'background: transparent; color: var(--ink-primary); border-color: transparent;'}
        >
          <span>{y}</span>
          <span class="flex h-1.5 items-center gap-1">
            {#if activity.byYear[y]?.hasJournal}
              <span
                class="h-1.5 w-1.5 rounded-full"
                style={y === draftYear ? 'background: var(--bg-surface);' : 'background: var(--accent-sage);'}
              ></span>
            {/if}
            {#if (activity.byYear[y]?.reminderCount ?? 0) > 0}
              <span
                class="h-1.5 w-1.5 rounded-full"
                style="background: var(--accent-terracotta);"
              ></span>
            {/if}
          </span>
        </button>
      {/each}
    </div>
  {/if}

  <!-- Footer -->
  <div
    class="mt-3 flex items-center justify-between border-t pt-2.5 text-[11px]"
    style="border-color: var(--border-hairline); color: var(--ink-muted);"
  >
    <div class="flex items-center gap-2.5">
      <span class="inline-flex items-center gap-1">
        <span class="h-1.5 w-1.5 rounded-full" style="background: var(--accent-sage);"></span>
        Jurnal
      </span>
      <span class="inline-flex items-center gap-1">
        <span class="h-1.5 w-1.5 rounded-full" style="background: var(--accent-terracotta);"></span>
        Pengingat
      </span>
    </div>

    <button
      type="button"
      onclick={pickTodayMonth}
      class="focus-ring rounded-lg px-2 py-1 font-medium transition-colors cursor-pointer"
      style="color: var(--accent-terracotta); background: var(--accent-terracotta-soft);"
    >
      Bulan Ini
    </button>
  </div>
</div>

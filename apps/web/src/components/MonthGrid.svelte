<script lang="ts">
  import { DAY_NAMES_SHORT_ID, buildMonthCells, formatDisplayDate } from '../lib/date.js';

  interface DayIndicator {
    hasJournal: boolean;
    reminderCount: number;
    hasConflict: boolean;
  }

  interface Props {
    year: number;
    monthIndex: number;
    selectedDate: string;
    today: string;
    indicators: Record<string, DayIndicator>;
    onSelectDate: (dateStr: string) => void;
  }

  let { year, monthIndex, selectedDate, today, indicators, onSelectDate }: Props = $props();
  let cells = $derived(buildMonthCells(year, monthIndex));
</script>

<div class="paper-card min-w-0 rounded-2xl p-2.5 sm:p-5">
  <div class="mb-2 grid grid-cols-7 gap-1 text-center">
    {#each DAY_NAMES_SHORT_ID as dayName}
      <div class="min-w-0 py-1 text-[10px] font-semibold tracking-wider uppercase sm:text-[11px]" style="color: var(--ink-muted);">
        {dayName}
      </div>
    {/each}
  </div>

  <div class="grid grid-cols-7 gap-1">
    {#each cells as cell (cell.dateStr)}
      <button
        type="button"
        onclick={() => onSelectDate(cell.dateStr)}
        aria-label={`Pilih tanggal ${formatDisplayDate(cell.dateStr)}`}
        aria-pressed={cell.dateStr === selectedDate}
        class="focus-ring relative flex h-12 min-w-0 flex-col items-center justify-between rounded-xl border p-1 transition-all cursor-pointer sm:h-14 sm:p-1.5"
        style={cell.dateStr === selectedDate
          ? 'background: var(--ink-primary); color: var(--bg-surface); border-color: var(--ink-primary);'
          : cell.dateStr === today
            ? 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta); border-color: var(--accent-terracotta);'
            : cell.inCurrentMonth
              ? 'background: transparent; color: var(--ink-primary); border-color: transparent;'
              : 'background: transparent; color: var(--ink-muted); opacity: 0.45; border-color: transparent;'}
      >
        <span class="tabular-nums text-sm font-medium leading-none">{cell.day}</span>
        <div class="flex items-center gap-1">
          {#if indicators[cell.dateStr]?.hasJournal}
            <span
              class="h-1.5 w-1.5 rounded-full"
              style={cell.dateStr === selectedDate ? 'background: var(--bg-surface);' : 'background: var(--accent-sage);'}
              title="Ada catatan jurnal"
            ></span>
          {/if}
          {#if (indicators[cell.dateStr]?.reminderCount ?? 0) > 0}
            <span
              class="h-1.5 w-1.5 rounded-full"
              style="background: var(--accent-terracotta);"
              title={`${indicators[cell.dateStr]?.reminderCount ?? 0} pengingat`}
            ></span>
          {/if}
          {#if indicators[cell.dateStr]?.hasConflict}
            <span
              class="h-1.5 w-1.5 rounded-full"
              style="background: var(--accent-amber);"
              title="Ada versi konflik"
            ></span>
          {/if}
        </div>
      </button>
    {/each}
  </div>

  <div class="mt-4 flex flex-wrap items-center gap-4 border-t pt-3 text-[11px]" style="border-color: var(--border-hairline); color: var(--ink-muted);">
    <span class="inline-flex items-center gap-1.5">
      <span class="h-2 w-2 rounded-full" style="background: var(--accent-sage);"></span>
      Jurnal
    </span>
    <span class="inline-flex items-center gap-1.5">
      <span class="h-2 w-2 rounded-full" style="background: var(--accent-terracotta);"></span>
      Pengingat
    </span>
    <span class="inline-flex items-center gap-1.5">
      <span class="h-2 w-2 rounded-full" style="background: var(--accent-amber);"></span>
      Konflik tersimpan
    </span>
  </div>
</div>

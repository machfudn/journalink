<script lang="ts">
  import { DAY_NAMES_SHORT_ID, buildWeekCells } from '../lib/date.js';

  interface Props {
    selectedDate: string;
    today: string;
    hasActivity: (dateStr: string) => boolean;
    onSelectDate: (dateStr: string) => void;
  }

  let { selectedDate, today, hasActivity, onSelectDate }: Props = $props();
  let cells = $derived(buildWeekCells(selectedDate));
</script>

<div class="paper-card grid min-w-0 grid-cols-7 gap-1 rounded-2xl p-1.5 sm:p-2">
  {#each cells as cell, i (cell.dateStr)}
    <button
      type="button"
      onclick={() => onSelectDate(cell.dateStr)}
      class="focus-ring flex min-w-0 flex-col items-center gap-1 rounded-xl py-2 transition-all cursor-pointer"
      style={cell.dateStr === selectedDate
        ? 'background: var(--ink-primary); color: var(--bg-surface);'
        : cell.dateStr === today
          ? 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta);'
          : 'color: var(--ink-primary);'}
    >
      <span class="text-[10px] font-semibold uppercase opacity-70">{DAY_NAMES_SHORT_ID[i]}</span>
      <span class="tabular-nums text-sm font-semibold">{cell.day}</span>
      <span
        class="h-1.5 w-1.5 rounded-full"
        style={hasActivity(cell.dateStr)
          ? cell.dateStr === selectedDate
            ? 'background: var(--accent-terracotta);'
            : 'background: var(--accent-sage);'
          : 'background: transparent;'}
      ></span>
    </button>
  {/each}
</div>

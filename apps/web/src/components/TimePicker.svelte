<script lang="ts">
  import { uses12HourClock } from '../lib/date.js';

  interface Props {
    value: string;
    id?: string;
    ariaLabel?: string;
  }

  let { value = $bindable('09:00'), id, ariaLabel = 'Pilih jam pengingat' }: Props = $props();

  const is12Hour = uses12HourClock();
  const hours24 = Array.from({ length: 24 }, (_, i) => i);
  const hours12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const minutes = Array.from({ length: 60 }, (_, i) => i);

  function parseTime(t: string): { hour24: number; minute: number } {
    const match = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!match) return { hour24: 9, minute: 0 };
    const h = Math.min(23, Math.max(0, Number(match[1])));
    const m = Math.min(59, Math.max(0, Number(match[2])));
    return { hour24: h, minute: m };
  }

  const parsed = $derived(parseTime(value));
  const hour12Value = $derived(parsed.hour24 % 12 === 0 ? 12 : parsed.hour24 % 12);
  const periodValue = $derived<'AM' | 'PM'>(parsed.hour24 >= 12 ? 'PM' : 'AM');

  function setTime(hour24: number, minute: number) {
    value = `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  function handleHour24Change(e: Event) {
    const nextHour = Number((e.currentTarget as HTMLSelectElement).value);
    setTime(nextHour, parsed.minute);
  }

  function handleHour12Change(e: Event) {
    const nextHour12 = Number((e.currentTarget as HTMLSelectElement).value);
    const nextHour24 = periodValue === 'PM' ? (nextHour12 % 12) + 12 : nextHour12 % 12;
    setTime(nextHour24, parsed.minute);
  }

  function handleMinuteChange(e: Event) {
    const nextMinute = Number((e.currentTarget as HTMLSelectElement).value);
    setTime(parsed.hour24, nextMinute);
  }

  function handlePeriodChange(e: Event) {
    const nextPeriod = (e.currentTarget as HTMLSelectElement).value as 'AM' | 'PM';
    if (nextPeriod === periodValue) return;
    const nextHour24 = nextPeriod === 'PM' ? parsed.hour24 + 12 : parsed.hour24 - 12;
    setTime(nextHour24, parsed.minute);
  }
</script>

<div
  role="group"
  aria-label={ariaLabel}
  class="inline-flex items-center gap-0.5 rounded-lg border px-2 py-2 text-sm tabular-nums"
  style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
>
  {#if is12Hour}
    <select
      {id}
      aria-label="Jam"
      value={String(hour12Value)}
      onchange={handleHour12Change}
      class="focus-ring cursor-pointer appearance-none rounded bg-transparent px-1 text-center text-sm outline-none"
      style="color: var(--ink-primary);"
    >
      {#each hours12 as h (h)}
        <option value={String(h)} style="background: var(--bg-surface); color: var(--ink-primary);">{h}</option>
      {/each}
    </select>
  {:else}
    <select
      {id}
      aria-label="Jam"
      value={String(parsed.hour24)}
      onchange={handleHour24Change}
      class="focus-ring cursor-pointer appearance-none rounded bg-transparent px-1 text-center text-sm outline-none"
      style="color: var(--ink-primary);"
    >
      {#each hours24 as h (h)}
        <option value={String(h)} style="background: var(--bg-surface); color: var(--ink-primary);">
          {String(h).padStart(2, '0')}
        </option>
      {/each}
    </select>
  {/if}

  <span class="select-none text-xs" style="color: var(--ink-muted);">:</span>

  <select
    aria-label="Menit"
    value={String(parsed.minute)}
    onchange={handleMinuteChange}
    class="focus-ring cursor-pointer appearance-none rounded bg-transparent px-1 text-center text-sm outline-none"
    style="color: var(--ink-primary);"
  >
    {#each minutes as m (m)}
      <option value={String(m)} style="background: var(--bg-surface); color: var(--ink-primary);">
        {String(m).padStart(2, '0')}
      </option>
    {/each}
  </select>

  {#if is12Hour}
    <select
      aria-label="AM/PM"
      value={periodValue}
      onchange={handlePeriodChange}
      class="focus-ring ml-1 cursor-pointer appearance-none rounded bg-transparent px-1 text-center text-xs font-medium outline-none"
      style="color: var(--ink-secondary);"
    >
      <option value="AM" style="background: var(--bg-surface); color: var(--ink-primary);">AM</option>
      <option value="PM" style="background: var(--bg-surface); color: var(--ink-primary);">PM</option>
    </select>
  {/if}
</div>

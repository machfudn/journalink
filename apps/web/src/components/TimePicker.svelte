<script lang="ts">
  import { tick } from 'svelte';
  import { Check, ChevronDown, Clock } from 'lucide-svelte';
  import { formatTime, uses12HourClock } from '../lib/date.js';

  interface Props {
    value: string;
    id?: string;
    ariaLabel?: string;
  }

  interface TimeOption {
    value: string; // HH:MM (24-hour canonical)
    label: string; // locale-formatted display string
    isCustom?: boolean;
  }

  let { value = $bindable('09:00'), id, ariaLabel = 'Pilih jam pengingat' }: Props = $props();

  const is12Hour = uses12HourClock();
  const listId = `time-picker-list-${Math.random().toString(36).slice(2, 9)}`;

  const BASE_SLOTS: TimeOption[] = Array.from({ length: 96 }, (_, i) => {
    const totalMinutes = i * 15;
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    const canonical = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return {
      value: canonical,
      label: formatTime(canonical),
    };
  });

  const BASE_SLOT_SET = new Set(BASE_SLOTS.map((s) => s.value));

  let containerEl = $state<HTMLDivElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLUListElement | null>(null);

  let isOpen = $state(false);
  let openUpward = $state(false);
  let isTyping = $state(false);
  let query = $state(formatTime(value));
  let activeIndex = $state(0);
  let invalidFlash = $state(false);
  let invalidTimer: ReturnType<typeof setTimeout> | null = null;

  function toCanonical(hour24: number, minute: number): string {
    return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  function normalizeCommittedValue(raw: string): string {
    const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
    if (!match) return '09:00';
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return '09:00';
    return toCanonical(h, m);
  }

  const committedValue = $derived(normalizeCommittedValue(value));
  const committedLabel = $derived(formatTime(committedValue));

  // Keep visible text synced when parent changes `value` while not actively typing
  $effect(() => {
    const nextLabel = committedLabel;
    if (!isTyping) {
      query = nextLabel;
    }
  });

  /**
   * Flexible time parser supporting:
   * - "09:30", "9:30", "09.30", "9.30", "09 30"
   * - Compact digits: "9" -> 09:00, "14" -> 14:00, "930" -> 09:30, "0930" -> 09:30
   * - Meridiem suffixes: "2pm", "2:30pm", "2.30 pm", "230p", "12am", "9a"
   */
  function parseFlexibleTime(raw: string): string | null {
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned) return null;

    // Extract optional am/pm (or shorthand a/p) suffix
    const meridiemMatch = /^(.*?)\s*([ap])\.?m?\.?$/i.exec(cleaned);
    let meridiem: 'am' | 'pm' | null = null;
    let body = cleaned;

    if (meridiemMatch) {
      const candidateBody = (meridiemMatch[1] ?? '').trim();
      const meridiemChar = (meridiemMatch[2] ?? '').toLowerCase();
      if (!candidateBody || !meridiemChar) return null;
      meridiem = meridiemChar === 'p' ? 'pm' : 'am';
      body = candidateBody;
    }

    let hour: number | null = null;
    let minute = 0;

    const sepMatch = /^(\d{1,2})\s*[:.\s-]\s*(\d{1,2})$/.exec(body);
    if (sepMatch) {
      hour = Number(sepMatch[1]);
      minute = Number(sepMatch[2]);
    } else if (/^\d{1,4}$/.test(body)) {
      if (body.length <= 2) {
        hour = Number(body);
        minute = 0;
      } else if (body.length === 3) {
        hour = Number(body.slice(0, 1));
        minute = Number(body.slice(1));
      } else {
        hour = Number(body.slice(0, 2));
        minute = Number(body.slice(2));
      }
    } else {
      return null;
    }

    if (hour === null || Number.isNaN(hour) || Number.isNaN(minute)) return null;
    if (minute < 0 || minute > 59) return null;

    if (meridiem) {
      if (hour < 1 || hour > 12) return null;
      if (meridiem === 'am') {
        hour = hour === 12 ? 0 : hour;
      } else {
        hour = hour === 12 ? 12 : hour + 12;
      }
    } else if (hour < 0 || hour > 23) {
      return null;
    }

    return toCanonical(hour, minute);
  }

  function rankOption(option: TimeOption, rawQuery: string): number | null {
    const q = rawQuery.trim().toLowerCase();
    const qNorm = q.replace(/\./g, ':').replace(/\s+/g, '');
    const qDigits = q.replace(/\D/g, '');
    const labelNorm = option.label.toLowerCase().replace(/\./g, ':').replace(/\s+/g, '');
    const valueNorm = option.value.toLowerCase();
    const valueCompact = valueNorm.replace(':', '');
    const [hStr = '00', mStr = '00'] = option.value.split(':');
    const hNum = Number(hStr);
    const hUnpadded = String(hNum);
    const h12Unpadded = String(hNum % 12 === 0 ? 12 : hNum % 12);

    // Rank 1: Exact match
    if (labelNorm === qNorm || valueNorm === qNorm || (qDigits.length >= 3 && valueCompact === qDigits)) {
      return 1;
    }

    // Rank 2: Hour starts with typed hour digits (e.g. "9" -> 09:00, 09:15, 09:30, 09:45)
    if (/^\d{1,2}$/.test(qNorm)) {
      if (
        hUnpadded === qNorm ||
        hStr === qNorm ||
        (is12Hour && h12Unpadded === qNorm)
      ) {
        return 2;
      }
      if (hStr.startsWith(qNorm) || hUnpadded.startsWith(qNorm)) {
        return 3;
      }
    }

    // Rank 3: Prefix match on formatted label or 24h value
    if (labelNorm.startsWith(qNorm) || valueNorm.startsWith(qNorm) || (qDigits && valueCompact.startsWith(qDigits))) {
      return 3;
    }

    // Rank 4: Substring match (e.g. "9" also matches "19:00", "30" matches ":30")
    if (
      labelNorm.includes(qNorm) ||
      valueNorm.includes(qNorm) ||
      (qDigits && (valueCompact.includes(qDigits) || mStr.includes(qDigits)))
    ) {
      return 4;
    }

    return null;
  }

  const filteredOptions = $derived.by((): TimeOption[] => {
    const trimmed = query.trim();
    if (!isTyping || !trimmed) {
      return BASE_SLOTS;
    }

    const parsed = parseFlexibleTime(trimmed);
    const ranked: { option: TimeOption; rank: number; order: number }[] = [];

    for (let i = 0; i < BASE_SLOTS.length; i++) {
      const slot = BASE_SLOTS[i];
      if (!slot) continue;
      const rank = rankOption(slot, trimmed);
      if (rank !== null) {
        ranked.push({ option: slot, rank, order: i });
      }
    }

    ranked.sort((a, b) => a.rank - b.rank || a.order - b.order);

    const results: TimeOption[] = [];

    // Surface custom typed valid time (not in 15-min intervals) at the very top
    if (parsed && !BASE_SLOT_SET.has(parsed)) {
      results.push({
        value: parsed,
        label: formatTime(parsed),
        isCustom: true,
      });
    } else if (parsed && BASE_SLOT_SET.has(parsed)) {
      // Ensure exact parsed match floats to the top
      const exactIdx = ranked.findIndex((r) => r.option.value === parsed);
      if (exactIdx > 0) {
        const [exact] = ranked.splice(exactIdx, 1);
        if (exact) ranked.unshift(exact);
      }
    }

    for (const item of ranked) {
      results.push(item.option);
    }

    return results;
  });

  function updateDropdownDirection() {
    if (!containerEl) return;
    const rect = containerEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;
  }

  async function scrollActiveIntoView(block: ScrollLogicalPosition = 'nearest') {
    await tick();
    if (!listEl) return;
    const el = listEl.querySelector(`[data-option-index="${activeIndex}"]`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ block });
    }
  }

  async function openDropdown(selectText = false) {
    updateDropdownDirection();
    isOpen = true;

    const currentIdx = filteredOptions.findIndex((o) => o.value === committedValue);
    activeIndex = currentIdx >= 0 ? currentIdx : 0;

    if (selectText) {
      await tick();
      inputEl?.select();
    }

    await scrollActiveIntoView('center');
  }

  function closeDropdown() {
    isOpen = false;
    isTyping = false;
  }

  function triggerInvalidFlash() {
    invalidFlash = true;
    if (invalidTimer) clearTimeout(invalidTimer);
    invalidTimer = setTimeout(() => {
      invalidFlash = false;
    }, 900);
  }

  function selectOption(option: TimeOption) {
    value = option.value;
    query = option.label;
    closeDropdown();
  }

  function handleFocus() {
    void openDropdown(true);
  }

  function handleInput(e: Event) {
    const next = (e.currentTarget as HTMLInputElement).value;
    query = next;
    isTyping = true;
    invalidFlash = false;
    if (!isOpen) {
      updateDropdownDirection();
      isOpen = true;
    }
    activeIndex = 0;
    void scrollActiveIntoView('nearest');
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.isComposing) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        void openDropdown(false);
        return;
      }
      if (filteredOptions.length > 0) {
        activeIndex = (activeIndex + 1) % filteredOptions.length;
        void scrollActiveIntoView('nearest');
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        void openDropdown(false);
        return;
      }
      if (filteredOptions.length > 0) {
        activeIndex = (activeIndex - 1 + filteredOptions.length) % filteredOptions.length;
        void scrollActiveIntoView('nearest');
      }
      return;
    }

    if (e.key === 'Enter') {
      if (isOpen && filteredOptions.length > 0) {
        e.preventDefault();
        const chosen = filteredOptions[activeIndex] ?? filteredOptions[0];
        if (chosen) selectOption(chosen);
        return;
      }

      if (isTyping) {
        e.preventDefault();
        const parsed = parseFlexibleTime(query);
        if (parsed) {
          value = parsed;
          query = formatTime(parsed);
          closeDropdown();
        } else {
          query = committedLabel;
          isTyping = false;
          triggerInvalidFlash();
        }
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        query = committedLabel;
        closeDropdown();
      }
      return;
    }

    if (e.key === 'Tab') {
      commitOrRevert();
      closeDropdown();
    }
  }

  function commitOrRevert() {
    if (!isTyping) {
      query = committedLabel;
      return;
    }
    const parsed = parseFlexibleTime(query);
    if (parsed) {
      value = parsed;
      query = formatTime(parsed);
    } else {
      query = committedLabel;
    }
    isTyping = false;
  }

  function handleBlur(e: FocusEvent) {
    const related = e.relatedTarget as Node | null;
    if (related && containerEl?.contains(related)) return;
    commitOrRevert();
    closeDropdown();
  }

  function toggleDropdown(e: MouseEvent) {
    e.preventDefault();
    if (isOpen) {
      commitOrRevert();
      closeDropdown();
      inputEl?.focus();
    } else {
      inputEl?.focus();
      void openDropdown(true);
    }
  }
</script>

<div bind:this={containerEl} class="relative w-full sm:w-[138px] shrink-0">
  <div
    class="flex items-center gap-1.5 rounded-lg border px-2.5 py-2 transition-colors"
    style={`border-color: ${
      invalidFlash
        ? 'var(--accent-terracotta)'
        : isOpen
          ? 'var(--ink-secondary)'
          : 'var(--border-hairline)'
    }; background: var(--bg-surface); color: var(--ink-primary);`}
  >
    <Clock class="h-3.5 w-3.5 shrink-0" style="color: var(--ink-muted);" />
    <input
      bind:this={inputEl}
      {id}
      type="text"
      role="combobox"
      inputmode="text"
      autocomplete="off"
      spellcheck="false"
      value={query}
      aria-label={ariaLabel}
      aria-expanded={isOpen}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={isOpen && filteredOptions[activeIndex] ? `${listId}-opt-${activeIndex}` : undefined}
      aria-invalid={invalidFlash}
      placeholder={is12Hour ? '9:00 AM' : '09:00'}
      onfocus={handleFocus}
      oninput={handleInput}
      onkeydown={handleKeydown}
      onblur={handleBlur}
      class="w-full min-w-0 bg-transparent text-sm tabular-nums outline-none placeholder:opacity-45"
      style="color: var(--ink-primary);"
    />
    <button
      type="button"
      tabindex="-1"
      aria-label={isOpen ? 'Tutup daftar jam' : 'Buka daftar jam'}
      onmousedown={toggleDropdown}
      class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded transition-transform cursor-pointer"
      style={`color: var(--ink-muted); transform: rotate(${isOpen ? '180deg' : '0deg'});`}
    >
      <ChevronDown class="h-3.5 w-3.5" />
    </button>
  </div>

  {#if isOpen}
    <ul
      bind:this={listEl}
      id={listId}
      role="listbox"
      aria-label={ariaLabel}
      class={`absolute left-0 right-0 z-30 max-h-56 overflow-y-auto rounded-xl border p-1 ${
        openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
      }`}
      style="border-color: var(--border-hairline); background: var(--bg-surface); box-shadow: var(--shadow-paper);"
    >
      {#if filteredOptions.length === 0}
        <li class="px-2.5 py-2 text-xs" style="color: var(--ink-muted);">
          Format tidak dikenal. Coba {is12Hour ? '9:30 AM atau 14:15' : '09:30 atau 14:15'}.
        </li>
      {:else}
        {#each filteredOptions as option, idx (option.isCustom ? `custom-${option.value}` : option.value)}
          <li
            id={`${listId}-opt-${idx}`}
            data-option-index={idx}
            role="option"
            aria-selected={option.value === committedValue}
            onmouseenter={() => (activeIndex = idx)}
            onmousedown={(e) => {
              e.preventDefault();
              selectOption(option);
            }}
            class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm tabular-nums transition-colors"
            style={idx === activeIndex
              ? 'background: var(--bg-subtle); color: var(--ink-primary);'
              : option.value === committedValue
                ? 'color: var(--accent-terracotta);'
                : 'color: var(--ink-secondary);'}
          >
            <span class="truncate">
              {#if option.isCustom}
                <span class="font-medium" style="color: var(--accent-terracotta);">Gunakan {option.label}</span>
              {:else}
                {option.label}
              {/if}
            </span>
            {#if option.value === committedValue}
              <Check class="h-3.5 w-3.5 shrink-0" style="color: var(--accent-terracotta);" />
            {/if}
          </li>
        {/each}
      {/if}
    </ul>
  {/if}
</div>

<script lang="ts">
  import type { Reminder } from '@journalink/shared';
  import { Bell, Check, CheckCircle2, Circle, Loader2, Plus, Trash2, X } from 'lucide-svelte';
  import { formatTime } from '../lib/date.js';
  import TimePicker from './TimePicker.svelte';

  interface Props {
    localDate: string;
    reminders: Reminder[];
    highlightedReminderId?: string | null;
    onAdd: (data: { title: string; dueTime: string; notes: string }) => Promise<void>;
    onToggleComplete: (reminder: Reminder) => Promise<void>;
    onDelete: (reminder: Reminder) => Promise<void>;
  }

  let { localDate, reminders, highlightedReminderId = null, onAdd, onToggleComplete, onDelete }: Props = $props();

  let listEl = $state<HTMLUListElement | null>(null);

  let title = $state('');
  let dueTime = $state('09:00');
  let notes = $state('');
  let showForm = $state(false);
  let confirmDeleteId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);

  $effect(() => {
    localDate;
    showForm = false;
    confirmDeleteId = null;
  });

  $effect(() => {
    const targetId = highlightedReminderId;
    if (!targetId || !listEl) return;
    const itemEl = listEl.querySelector(`[data-reminder-id="${CSS.escape(targetId)}"]`);
    if (itemEl instanceof HTMLElement) {
      itemEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  async function handleDelete(reminder: Reminder) {
    if (deletingId) return;
    deletingId = reminder.id;
    try {
      await onDelete(reminder);
      confirmDeleteId = null;
    } finally {
      deletingId = null;
    }
  }

  async function submitReminder(e: SubmitEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await onAdd({ title: title.trim(), dueTime, notes: notes.trim() });
    title = '';
    notes = '';
    showForm = false;
  }
</script>

<div class="space-y-3 border-t pt-5" style="border-color: var(--border-hairline);">
  <div class="flex items-center justify-between">
    <h3 class="flex items-center gap-2 text-sm font-semibold" style="color: var(--ink-primary);">
      <Bell class="h-4 w-4" style="color: var(--accent-terracotta);" />
      <span>Pengingat ({reminders.length})</span>
    </h3>
    <button
      type="button"
      onclick={() => (showForm = !showForm)}
      title="Tambah pengingat"
      aria-label="Tambah pengingat"
      class="focus-ring inline-flex h-8 w-8 items-center justify-center gap-1 rounded-lg text-xs font-medium cursor-pointer sm:h-auto sm:w-auto sm:px-2.5 sm:py-1"
      style="background: var(--accent-terracotta-soft); color: var(--accent-terracotta);"
    >
      <Plus class="h-3.5 w-3.5 shrink-0" />
      <span class="hidden sm:inline">Tambah</span>
    </button>
  </div>

  {#if showForm}
    <form onsubmit={submitReminder} class="space-y-2.5 rounded-xl border p-3" style="border-color: var(--border-hairline); background: var(--bg-subtle);">
      <div class="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          bind:value={title}
          required
          placeholder="Ingatkan saya untuk…"
          class="flex-1 rounded-lg border px-3 py-2 text-sm outline-none"
          style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
        />
        <TimePicker bind:value={dueTime} />
      </div>
      <input
        type="text"
        bind:value={notes}
        placeholder="Catatan tambahan (opsional)"
        class="w-full rounded-lg border px-3 py-1.5 text-xs outline-none"
        style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);"
      />
      <div class="flex justify-end gap-2">
        <button
          type="button"
          onclick={() => (showForm = false)}
          class="rounded-lg px-3 py-1.5 text-xs cursor-pointer"
          style="color: var(--ink-muted);"
        >
          Batal
        </button>
        <button
          type="submit"
          class="rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
          style="background: var(--accent-terracotta); color: #fff;"
        >
          Simpan Pengingat
        </button>
      </div>
    </form>
  {/if}

  {#if reminders.length === 0 && !showForm}
    <p class="py-2 text-xs" style="color: var(--ink-muted);">Belum ada pengingat untuk tanggal ini.</p>
  {:else}
    <ul bind:this={listEl} class="space-y-2">
      {#each reminders as reminder (reminder.id)}
        <li
          data-reminder-id={reminder.id}
          class="flex items-start gap-3 rounded-xl border p-3 transition-all duration-300"
          style={`border-color: ${highlightedReminderId === reminder.id ? 'var(--accent-terracotta)' : 'var(--border-hairline)'}; background: ${highlightedReminderId === reminder.id ? 'var(--accent-terracotta-soft)' : 'transparent'}; ${reminder.completedAt ? 'opacity: 0.6;' : ''}`}
        >
          <button
            type="button"
            onclick={() => onToggleComplete(reminder)}
            class="mt-0.5 shrink-0 cursor-pointer"
            aria-label={reminder.completedAt ? 'Tandai belum selesai' : 'Tandai selesai'}
          >
            {#if reminder.completedAt}
              <CheckCircle2 class="h-4 w-4" style="color: var(--accent-sage);" />
            {:else}
              <Circle class="h-4 w-4" style="color: var(--ink-muted);" />
            {/if}
          </button>
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-2">
              <p
                class="text-sm font-medium"
                style={`color: var(--ink-primary); ${reminder.completedAt ? 'text-decoration: line-through;' : ''}`}
              >
                {reminder.title}
              </p>
              <span
                class="tabular-nums shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                style="background: var(--bg-subtle); color: var(--ink-secondary);"
              >
                {formatTime(reminder.dueTime)}
              </span>
            </div>
            {#if reminder.notes}
              <p class="mt-0.5 text-xs" style="color: var(--ink-muted);">{reminder.notes}</p>
            {/if}
          </div>
          {#if confirmDeleteId === reminder.id}
            <div class="inline-flex shrink-0 items-center gap-1 rounded-lg border px-1 py-0.5" style="border-color: var(--accent-terracotta); background: var(--accent-terracotta-soft);">
              <button
                type="button"
                disabled={deletingId === reminder.id}
                onclick={() => handleDelete(reminder)}
                title="Konfirmasi hapus pengingat"
                aria-label="Konfirmasi hapus pengingat"
                class="focus-ring inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium cursor-pointer disabled:opacity-60"
                style="background: var(--accent-terracotta); color: #fff;"
              >
                {#if deletingId === reminder.id}
                  <Loader2 class="h-3 w-3 animate-spin" />
                {:else}
                  <Check class="h-3 w-3" />
                {/if}
                <span class="hidden sm:inline">Yakin</span>
              </button>
              <button
                type="button"
                disabled={deletingId === reminder.id}
                onclick={() => (confirmDeleteId = null)}
                title="Batal hapus"
                aria-label="Batal hapus"
                class="focus-ring inline-flex h-6 w-6 items-center justify-center rounded-md cursor-pointer"
                style="color: var(--ink-secondary);"
              >
                <X class="h-3 w-3" />
              </button>
            </div>
          {:else}
            <button
              type="button"
              onclick={() => (confirmDeleteId = reminder.id)}
              class="shrink-0 p-1 cursor-pointer"
              style="color: var(--ink-muted);"
              title="Hapus pengingat"
              aria-label="Hapus pengingat"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

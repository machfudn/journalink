<script lang="ts">
  import type { Reminder } from '@journalink/shared';
  import { Bell, CheckCircle2, Circle, Plus, Trash2 } from 'lucide-svelte';

  interface Props {
    localDate: string;
    reminders: Reminder[];
    onAdd: (data: { title: string; dueTime: string; notes: string }) => Promise<void>;
    onToggleComplete: (reminder: Reminder) => Promise<void>;
    onDelete: (reminder: Reminder) => Promise<void>;
  }

  let { localDate, reminders, onAdd, onToggleComplete, onDelete }: Props = $props();

  let title = $state('');
  let dueTime = $state('09:00');
  let notes = $state('');
  let showForm = $state(false);

  $effect(() => {
    localDate;
    showForm = false;
  });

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
      class="focus-ring inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer"
      style="background: var(--accent-terracotta-soft); color: var(--accent-terracotta);"
    >
      <Plus class="h-3.5 w-3.5" />
      <span>Tambah</span>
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
        <input
          type="time"
          bind:value={dueTime}
          required
          class="tabular-nums rounded-lg border px-3 py-2 text-sm outline-none"
          style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
        />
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
    <ul class="space-y-2">
      {#each reminders as reminder (reminder.id)}
        <li
          class="flex items-start gap-3 rounded-xl border p-3 transition-opacity"
          style={`border-color: var(--border-hairline); ${reminder.completedAt ? 'opacity: 0.6;' : ''}`}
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
                {reminder.dueTime}
              </span>
            </div>
            {#if reminder.notes}
              <p class="mt-0.5 text-xs" style="color: var(--ink-muted);">{reminder.notes}</p>
            {/if}
          </div>
          <button
            type="button"
            onclick={() => onDelete(reminder)}
            class="shrink-0 p-1 cursor-pointer"
            style="color: var(--ink-muted);"
            aria-label="Hapus pengingat"
          >
            <Trash2 class="h-3.5 w-3.5" />
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<script lang="ts">
  import type { Reminder } from '@journalink/shared';
  import { Bell, Check, CheckCircle2, Circle, Pencil, Plus, Save, Trash2, X } from 'lucide-svelte';
  import { formatTime } from '../lib/date.js';
  import Spinner from './Spinner.svelte';
  import TimePicker from './TimePicker.svelte';

  interface Props {
    localDate: string;
    reminders: Reminder[];
    highlightedReminderId?: string | null;
    onAdd: (data: { title: string; dueTime: string; notes: string }) => Promise<void>;
    onUpdate: (
      reminder: Reminder,
      data: { localDate: string; title: string; dueTime: string; notes: string },
    ) => Promise<void>;
    onToggleComplete: (reminder: Reminder) => Promise<void>;
    onDelete: (reminder: Reminder) => Promise<void>;
  }

  let {
    localDate,
    reminders,
    highlightedReminderId = null,
    onAdd,
    onUpdate,
    onToggleComplete,
    onDelete,
  }: Props = $props();

  let listEl = $state<HTMLUListElement | null>(null);

  let title = $state('');
  let dueTime = $state('09:00');
  let notes = $state('');
  let savingNew = $state(false);
  let showForm = $state(false);

  let editingId = $state<string | null>(null);
  let editTitle = $state('');
  let editDueTime = $state('09:00');
  let editDate = $state('');
  let editNotes = $state('');
  let savingEdit = $state(false);

  let confirmDeleteId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);

  $effect(() => {
    localDate;
    showForm = false;
    editingId = null;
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

  function startEdit(reminder: Reminder) {
    showForm = false;
    confirmDeleteId = null;
    editingId = reminder.id;
    editTitle = reminder.title;
    editDueTime = reminder.dueTime;
    editDate = reminder.localDate;
    editNotes = reminder.notes;
  }

  function cancelEdit() {
    editingId = null;
  }

  async function submitEdit(e: SubmitEvent, reminder: Reminder) {
    e.preventDefault();
    if (!editTitle.trim() || !editDate || savingEdit) return;
    savingEdit = true;
    try {
      await onUpdate(reminder, {
        localDate: editDate,
        title: editTitle.trim(),
        dueTime: editDueTime,
        notes: editNotes.trim(),
      });
      editingId = null;
    } finally {
      savingEdit = false;
    }
  }

  function handleEditKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && editingId !== null) {
      e.preventDefault();
      cancelEdit();
    }
  }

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
    if (!title.trim() || savingNew) return;
    savingNew = true;
    try {
      await onAdd({ title: title.trim(), dueTime, notes: notes.trim() });
      title = '';
      notes = '';
      showForm = false;
    } finally {
      savingNew = false;
    }
  }
</script>

<svelte:window onkeydown={handleEditKeydown} />

<div class="min-w-0 space-y-3 border-t pt-5" style="border-color: var(--border-hairline);">
  <div class="flex items-center justify-between">
    <h3 class="flex items-center gap-2 text-sm font-semibold" style="color: var(--ink-primary);">
      <Bell class="h-4 w-4" style="color: var(--accent-terracotta);" />
      <span>Pengingat ({reminders.length})</span>
    </h3>
    <button
      type="button"
      onclick={() => {
        editingId = null;
        confirmDeleteId = null;
        showForm = !showForm;
      }}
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
          class="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm outline-none"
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
          title="Batal"
          aria-label="Batal tambah pengingat"
          class="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-lg text-xs cursor-pointer sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
          style="color: var(--ink-muted);"
        >
          <X class="h-4 w-4 sm:hidden" />
          <span class="hidden sm:inline">Batal</span>
        </button>
        <button
          type="submit"
          disabled={savingNew}
          aria-busy={savingNew}
          title="Simpan Pengingat"
          aria-label="Simpan Pengingat"
          class="focus-ring relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-xs font-medium cursor-pointer disabled:opacity-70 sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
          style="background: var(--accent-terracotta); color: #fff;"
        >
          <span class={`inline-flex items-center justify-center gap-1.5 ${savingNew ? 'invisible' : ''}`}>
            <Save class="h-4 w-4 shrink-0 sm:h-3.5 sm:w-3.5" />
            <span class="hidden sm:inline">Simpan Pengingat</span>
          </span>
          {#if savingNew}
            <span class="absolute inset-0 flex items-center justify-center">
              <Spinner class="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </span>
          {/if}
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
          class="rounded-xl border p-3 transition-all duration-300"
          style={`border-color: ${highlightedReminderId === reminder.id || editingId === reminder.id ? 'var(--accent-terracotta)' : 'var(--border-hairline)'}; background: ${highlightedReminderId === reminder.id ? 'var(--accent-terracotta-soft)' : editingId === reminder.id ? 'var(--bg-subtle)' : 'transparent'}; ${reminder.completedAt && editingId !== reminder.id ? 'opacity: 0.6;' : ''}`}
        >
          {#if editingId === reminder.id}
            <form
              onsubmit={(e) => submitEdit(e, reminder)}
              class="space-y-2.5"
            >
              <input
                type="text"
                bind:value={editTitle}
                required
                placeholder="Judul pengingat…"
                aria-label="Edit judul pengingat"
                class="w-full rounded-lg border px-3 py-2 text-sm outline-none"
                style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
              />
              <div class="flex flex-col gap-2 sm:flex-row">
                <input
                  type="date"
                  bind:value={editDate}
                  required
                  aria-label="Edit tanggal pengingat"
                  class="min-w-0 flex-1 rounded-lg border px-3 py-2 text-xs outline-none"
                  style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
                />
                <TimePicker bind:value={editDueTime} />
              </div>
              <input
                type="text"
                bind:value={editNotes}
                placeholder="Catatan tambahan (opsional)"
                aria-label="Edit catatan pengingat"
                class="w-full rounded-lg border px-3 py-1.5 text-xs outline-none"
                style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);"
              />
              <div class="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onclick={cancelEdit}
                  title="Batal edit"
                  aria-label="Batal edit pengingat"
                  class="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-lg text-xs cursor-pointer sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
                  style="color: var(--ink-muted);"
                >
                  <X class="h-4 w-4 sm:hidden" />
                  <span class="hidden sm:inline">Batal</span>
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  aria-busy={savingEdit}
                  title="Simpan perubahan pengingat"
                  aria-label="Simpan perubahan pengingat"
                  class="focus-ring relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-xs font-medium cursor-pointer disabled:opacity-70 sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
                  style="background: var(--accent-terracotta); color: #fff;"
                >
                  <span class={`inline-flex items-center justify-center gap-1.5 ${savingEdit ? 'invisible' : ''}`}>
                    <Save class="h-4 w-4 shrink-0 sm:h-3.5 sm:w-3.5" />
                    <span class="hidden sm:inline">Simpan</span>
                  </span>
                  {#if savingEdit}
                    <span class="absolute inset-0 flex items-center justify-center">
                      <Spinner class="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    </span>
                  {/if}
                </button>
              </div>
            </form>
          {:else}
            <div class="flex items-start gap-3">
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
                <div class="flex min-w-0 items-baseline justify-between gap-2">
                  <p
                    class="min-w-0 text-sm font-medium [overflow-wrap:anywhere]"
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
                  <p class="mt-0.5 text-xs [overflow-wrap:anywhere]" style="color: var(--ink-muted);">{reminder.notes}</p>
                {/if}
              </div>
              {#if confirmDeleteId === reminder.id}
                <div class="inline-flex shrink-0 items-center gap-1 rounded-lg border px-1 py-0.5" style="border-color: var(--accent-terracotta); background: var(--accent-terracotta-soft);">
                  <button
                    type="button"
                    disabled={deletingId === reminder.id}
                    aria-busy={deletingId === reminder.id}
                    onclick={() => handleDelete(reminder)}
                    title="Konfirmasi hapus pengingat"
                    aria-label="Konfirmasi hapus pengingat"
                    class="focus-ring relative inline-flex h-6 items-center justify-center rounded-md px-1.5 text-[11px] font-medium cursor-pointer disabled:opacity-70"
                    style="background: var(--accent-terracotta); color: #fff;"
                  >
                    <span class={`inline-flex items-center gap-1 ${deletingId === reminder.id ? 'invisible' : ''}`}>
                      <Check class="h-3 w-3" />
                      <span class="hidden sm:inline">Yakin</span>
                    </span>
                    {#if deletingId === reminder.id}
                      <span class="absolute inset-0 flex items-center justify-center">
                        <Spinner class="h-3 w-3" />
                      </span>
                    {/if}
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
                <div class="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onclick={() => startEdit(reminder)}
                    class="focus-ring rounded-md p-1 cursor-pointer"
                    style="color: var(--ink-muted);"
                    title="Edit pengingat"
                    aria-label="Edit pengingat"
                  >
                    <Pencil class="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onclick={() => {
                      editingId = null;
                      confirmDeleteId = reminder.id;
                    }}
                    class="focus-ring rounded-md p-1 cursor-pointer"
                    style="color: var(--ink-muted);"
                    title="Hapus pengingat"
                    aria-label="Hapus pengingat"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </div>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

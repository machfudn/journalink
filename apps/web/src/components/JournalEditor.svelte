<script lang="ts">
  import type { JournalEntry, Mood } from '@journalink/shared';
  import { Check, Loader2, Save, Trash2, Tag, X } from 'lucide-svelte';

  interface Props {
    localDate: string;
    entry: JournalEntry | null;
    onSave: (data: { title: string; body: string; mood: Mood | null; tags: string[] }) => Promise<void>;
    onDelete: (entry: JournalEntry) => Promise<void>;
  }

  let { localDate, entry, onSave, onDelete }: Props = $props();

  const MOODS: { key: Mood; label: string }[] = [
    { key: 'calm', label: 'Tenang' },
    { key: 'happy', label: 'Senang' },
    { key: 'focused', label: 'Fokus' },
    { key: 'grateful', label: 'Bersyukur' },
    { key: 'tired', label: 'Lelah' },
    { key: 'stressed', label: 'Penat' },
  ];

  let title = $state('');
  let body = $state('');
  let mood = $state<Mood | null>(null);
  let tagInput = $state('');
  let saving = $state(false);
  let deleting = $state(false);
  let confirmingDelete = $state(false);
  let savedNotice = $state(false);

  $effect(() => {
    // Re-sync editor state whenever date or loaded entry changes
    localDate;
    entry?.id;
    title = entry?.title ?? '';
    body = entry?.body ?? '';
    mood = entry?.mood ?? null;
    tagInput = (entry?.tags ?? []).join(', ');
    savedNotice = false;
    confirmingDelete = false;
  });

  async function handleDelete() {
    if (!entry || deleting) return;
    deleting = true;
    try {
      await onDelete(entry);
      confirmingDelete = false;
    } finally {
      deleting = false;
    }
  }

  async function handleSave() {
    if (!title.trim() && !body.trim() && !mood && !tagInput.trim()) return;
    saving = true;
    try {
      const tags = tagInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 15);
      await onSave({ title: title.trim(), body, mood, tags });
      savedNotice = true;
      setTimeout(() => (savedNotice = false), 1800);
    } finally {
      saving = false;
    }
  }
</script>

<div class="space-y-4">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex flex-wrap gap-1.5">
      {#each MOODS as m (m.key)}
        <button
          type="button"
          onclick={() => (mood = mood === m.key ? null : m.key)}
          class="focus-ring rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
          style={mood === m.key
            ? 'background: var(--accent-sage-soft); border-color: var(--accent-sage); color: var(--accent-sage);'
            : 'background: transparent; border-color: var(--border-hairline); color: var(--ink-muted);'}
        >
          {m.label}
        </button>
      {/each}
    </div>

    {#if entry}
      {#if confirmingDelete}
        <div class="inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5" style="border-color: var(--accent-terracotta); background: var(--accent-terracotta-soft);">
          <button
            type="button"
            disabled={deleting}
            onclick={handleDelete}
            title="Konfirmasi hapus catatan"
            aria-label="Konfirmasi hapus catatan"
            class="focus-ring inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium cursor-pointer disabled:opacity-60"
            style="background: var(--accent-terracotta); color: #fff;"
          >
            {#if deleting}
              <Loader2 class="h-3.5 w-3.5 animate-spin" />
            {:else}
              <Check class="h-3.5 w-3.5" />
            {/if}
            <span>{deleting ? 'Menghapus…' : 'Yakin'}</span>
          </button>
          <button
            type="button"
            disabled={deleting}
            onclick={() => (confirmingDelete = false)}
            title="Batal hapus"
            aria-label="Batal hapus"
            class="focus-ring inline-flex h-7 w-7 items-center justify-center rounded-md text-xs cursor-pointer sm:w-auto sm:px-2"
            style="color: var(--ink-secondary);"
          >
            <X class="h-3.5 w-3.5 sm:hidden" />
            <span class="hidden sm:inline">Batal</span>
          </button>
        </div>
      {:else}
        <button
          type="button"
          onclick={() => (confirmingDelete = true)}
          class="focus-ring inline-flex h-8 w-8 items-center justify-center gap-1 rounded-lg text-xs transition-colors cursor-pointer sm:h-auto sm:w-auto sm:px-2 sm:py-1"
          style="color: var(--ink-muted);"
          title="Hapus catatan tanggal ini"
          aria-label="Hapus catatan tanggal ini"
        >
          <Trash2 class="h-3.5 w-3.5 shrink-0" />
          <span class="hidden sm:inline">Hapus</span>
        </button>
      {/if}
    {/if}
  </div>

  <input
    type="text"
    bind:value={title}
    placeholder="Judul hari ini…"
    class="font-serif-editorial w-full border-0 border-b bg-transparent pb-2 text-2xl font-medium outline-none placeholder:opacity-45"
    style="border-color: var(--border-hairline); color: var(--ink-primary);"
  />

  <textarea
    bind:value={body}
    rows="8"
    placeholder="Apa yang terjadi hari ini? Tulis dengan bebas — tersimpan otomatis di perangkat meski offline."
    class="w-full resize-y rounded-xl border bg-transparent p-3.5 text-sm leading-relaxed outline-none placeholder:opacity-50"
    style="border-color: var(--border-hairline); color: var(--ink-primary);"
  ></textarea>

  <div class="flex items-center gap-3 sm:justify-between">
    <div class="flex flex-1 items-center gap-2 rounded-xl border px-3 py-2" style="border-color: var(--border-hairline);">
      <Tag class="h-3.5 w-3.5 shrink-0" style="color: var(--ink-muted);" />
      <input
        type="text"
        bind:value={tagInput}
        placeholder="Tag dipisah koma (mis. kerja, refleksi)"
        class="w-full bg-transparent text-xs outline-none placeholder:opacity-50"
        style="color: var(--ink-secondary);"
      />
    </div>

    <button
      type="button"
      disabled={saving}
      onclick={handleSave}
      title={saving ? 'Menyimpan…' : savedNotice ? 'Tersimpan!' : 'Simpan Jurnal'}
      aria-label={saving ? 'Menyimpan…' : savedNotice ? 'Tersimpan!' : 'Simpan Jurnal'}
      class="focus-ring inline-flex h-9 w-9 shrink-0 items-center justify-center gap-2 rounded-xl text-sm font-medium transition-opacity cursor-pointer disabled:opacity-60 sm:h-auto sm:w-auto sm:px-4 sm:py-2"
      style="background: var(--ink-primary); color: var(--bg-surface);"
    >
      {#if saving}
        <Loader2 class="h-4 w-4 shrink-0 animate-spin" />
      {:else if savedNotice}
        <Check class="h-4 w-4 shrink-0" />
      {:else}
        <Save class="h-4 w-4 shrink-0" />
      {/if}
      <span class="hidden sm:inline">{saving ? 'Menyimpan…' : savedNotice ? 'Tersimpan!' : 'Simpan Jurnal'}</span>
    </button>
  </div>
</div>

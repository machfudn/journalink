<script lang="ts">
  import type { JournalEntry, Mood } from '@journalink/shared';
  import { Save, Trash2, Tag } from 'lucide-svelte';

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
  let savedNotice = $state(false);

  $effect(() => {
    // Re-sync editor state whenever date or loaded entry changes
    localDate;
    title = entry?.title ?? '';
    body = entry?.body ?? '';
    mood = entry?.mood ?? null;
    tagInput = (entry?.tags ?? []).join(', ');
    savedNotice = false;
  });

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
      <button
        type="button"
        onclick={() => onDelete(entry)}
        class="focus-ring inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors cursor-pointer"
        style="color: var(--ink-muted);"
        title="Hapus catatan tanggal ini"
      >
        <Trash2 class="h-3.5 w-3.5" />
        <span>Hapus</span>
      </button>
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

  <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
      class="focus-ring inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-opacity cursor-pointer disabled:opacity-60"
      style="background: var(--ink-primary); color: var(--bg-surface);"
    >
      <Save class="h-4 w-4" />
      <span>{saving ? 'Menyimpan…' : savedNotice ? 'Tersimpan!' : 'Simpan Jurnal'}</span>
    </button>
  </div>
</div>

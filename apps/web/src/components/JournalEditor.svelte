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

  const MAX_TAGS = 15;
  const MAX_TAG_LENGTH = 32;

  let title = $state('');
  let body = $state('');
  let mood = $state<Mood | null>(null);
  let tags = $state<string[]>([]);
  let tagInput = $state('');
  let tagHint = $state<string | null>(null);
  let highlightedTag = $state<string | null>(null);
  let highlightTimer: ReturnType<typeof setTimeout> | null = null;
  let tagInputEl = $state<HTMLInputElement | null>(null);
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
    tags = (entry?.tags ?? []).slice(0, MAX_TAGS);
    tagInput = '';
    tagHint = null;
    highlightedTag = null;
    savedNotice = false;
    confirmingDelete = false;
  });

  function pulseExistingTag(tag: string) {
    highlightedTag = tag;
    if (highlightTimer) clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => {
      if (highlightedTag === tag) highlightedTag = null;
    }, 900);
  }

  function addTagsFromRaw(raw: string) {
    const parts = raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);

    if (parts.length === 0) return;

    const next = [...tags];
    let addedAny = false;
    let hitLimit = false;
    let truncatedAny = false;

    for (const part of parts) {
      if (next.length >= MAX_TAGS) {
        hitLimit = true;
        break;
      }

      const value = part.slice(0, MAX_TAG_LENGTH);
      if (part.length > MAX_TAG_LENGTH) {
        truncatedAny = true;
      }

      const existing = next.find((t) => t.toLowerCase() === value.toLowerCase());
      if (existing) {
        pulseExistingTag(existing);
        tagHint = `Tag "${existing}" sudah ada.`;
        continue;
      }

      next.push(value);
      addedAny = true;
    }

    if (addedAny) {
      tags = next;
    }

    if (hitLimit) {
      tagHint = `Maksimal ${MAX_TAGS} tag per jurnal.`;
    } else if (truncatedAny) {
      tagHint = `Panjang tag dibatasi ${MAX_TAG_LENGTH} karakter.`;
    } else if (addedAny) {
      tagHint = null;
    }
  }

  function removeTag(index: number) {
    tags = tags.filter((_, i) => i !== index);
    if (tagHint?.startsWith('Maksimal')) {
      tagHint = null;
    }
    tagInputEl?.focus();
  }

  function handleTagKeydown(e: KeyboardEvent) {
    if (e.isComposing) return;

    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (tagInput.trim()) {
        addTagsFromRaw(tagInput);
        tagInput = '';
      }
      return;
    }

    if (e.key === 'Backspace' && tagInput.length === 0 && tags.length > 0) {
      e.preventDefault();
      removeTag(tags.length - 1);
    }
  }

  function handleTagInput(e: Event) {
    const value = (e.currentTarget as HTMLInputElement).value;
    if (value.includes(',')) {
      const segments = value.split(',');
      const tail = segments.pop() ?? '';
      const head = segments.join(',');
      if (head.trim()) {
        addTagsFromRaw(head);
      }
      tagInput = tail.slice(0, MAX_TAG_LENGTH);
      return;
    }

    tagInput = value.slice(0, MAX_TAG_LENGTH);
    if (tagHint && !tagHint.startsWith('Maksimal')) {
      tagHint = null;
    }
  }

  function handleTagPaste(e: ClipboardEvent) {
    const pasted = e.clipboardData?.getData('text') ?? '';
    if (!pasted.includes(',')) return;
    e.preventDefault();
    const combined = tagInput ? `${tagInput}${pasted}` : pasted;
    addTagsFromRaw(combined);
    tagInput = '';
  }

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
    if (!title.trim() && !body.trim() && !mood && tags.length === 0) {
      if (tagInput.trim()) {
        tagHint = 'Tekan Enter untuk menambahkan tag sebelum menyimpan.';
      }
      return;
    }
    saving = true;
    try {
      await onSave({ title: title.trim(), body, mood, tags: [...tags] });
      savedNotice = true;
      setTimeout(() => (savedNotice = false), 1800);
      if (tagInput.trim()) {
        tagHint = 'Jurnal tersimpan, tetapi teks tag ini belum di-Enter.';
      }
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

  <div class="space-y-1.5">
    <div class="flex items-start gap-3 sm:justify-between">
      <div
        role="presentation"
        onclick={() => tagInputEl?.focus()}
        class="flex min-h-[38px] flex-1 flex-wrap items-center gap-1.5 rounded-xl border px-3 py-1.5 transition-colors cursor-text"
        style={`border-color: ${tagHint ? 'var(--accent-terracotta)' : 'var(--border-hairline)'};`}
      >
        <Tag class="h-3.5 w-3.5 shrink-0" style="color: var(--ink-muted);" />

        {#each tags as tag, i (tag)}
          <span
            class={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-all ${highlightedTag === tag ? 'animate-pulse' : ''}`}
            style={highlightedTag === tag
              ? 'background: var(--accent-terracotta-soft); border-color: var(--accent-terracotta); color: var(--accent-terracotta);'
              : 'background: var(--ink-primary); border-color: var(--ink-primary); color: var(--bg-surface);'}
          >
            <span class="truncate">{tag}</span>
            <button
              type="button"
              onclick={(e) => {
                e.stopPropagation();
                removeTag(i);
              }}
              title={`Hapus tag ${tag}`}
              aria-label={`Hapus tag ${tag}`}
              class="focus-ring inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full opacity-75 transition-opacity hover:opacity-100 cursor-pointer"
            >
              <X class="h-2.5 w-2.5" />
            </button>
          </span>
        {/each}

        <input
          bind:this={tagInputEl}
          type="text"
          value={tagInput}
          maxlength={MAX_TAG_LENGTH}
          oninput={handleTagInput}
          onkeydown={handleTagKeydown}
          onpaste={handleTagPaste}
          disabled={tags.length >= MAX_TAGS}
          placeholder={tags.length >= MAX_TAGS
            ? `Batas ${MAX_TAGS} tag tercapai`
            : tags.length === 0
              ? 'Ketik tag lalu Enter atau koma…'
              : 'Tambah tag…'}
          aria-label="Tambah tag jurnal"
          class="min-w-[120px] flex-1 bg-transparent py-0.5 text-xs outline-none placeholder:opacity-50 disabled:cursor-not-allowed"
          style="color: var(--ink-secondary);"
        />

        {#if tags.length > 0}
          <span
            class="tabular-nums shrink-0 text-[10px] font-medium"
            style={`color: ${tags.length >= MAX_TAGS ? 'var(--accent-terracotta)' : 'var(--ink-muted)'};`}
          >
            {tags.length}/{MAX_TAGS}
          </span>
        {/if}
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

    {#if tagHint}
      <p role="status" class="px-1 text-[11px]" style="color: var(--accent-terracotta);">
        {tagHint}
      </p>
    {/if}
  </div>
</div>

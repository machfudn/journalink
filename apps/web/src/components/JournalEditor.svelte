<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import type { Component } from 'svelte';
  import type { JournalEntry, Mood } from '@journalink/shared';
  import {
    AlertCircle,
    Check,
    Loader2,
    Minimize2,
    Save,
    Tag,
    Trash2,
    X,
  } from 'lucide-svelte';
  import { MOOD_OPTIONS } from '../lib/moods.js';
  import { MAX_JOURNAL_BODY_CHARS, countWordsAndChars, type TextMetrics } from '../lib/markdown.js';
  import Spinner from './Spinner.svelte';

  type RichEditorComponent = Component<
    {
      value: string;
      rawMode: boolean;
      focusMode: boolean;
      onChange: (markdown: string) => void;
      onToggleRaw: () => void;
      onToggleFocus: () => void;
      onSaveShortcut?: () => void;
    },
    {
      setMarkdownContent: (md: string) => void;
      getMarkdown: () => string;
      focus: () => void;
    }
  >;

  let RichMarkdownEditor = $state<RichEditorComponent | null>(null);

  interface Props {
    localDate: string;
    entry: JournalEntry | null;
    autoSaveEnabled?: boolean;
    onToggleAutoSave?: (enabled: boolean) => void;
    onSave: (data: { title: string; body: string; mood: Mood | null; tags: string[] }) => Promise<JournalEntry | void>;
    onDelete: (entry: JournalEntry) => Promise<void>;
    onFlushSync?: () => void;
  }

  let {
    localDate,
    entry,
    autoSaveEnabled = true,
    onToggleAutoSave,
    onSave,
    onDelete,
    onFlushSync,
  }: Props = $props();

  const MOODS = MOOD_OPTIONS;
  const MAX_TAGS = 15;
  const MAX_TAG_LENGTH = 32;
  const AUTOSAVE_DELAY_MS = 800;

  type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'too-long';

  let title = $state('');
  let body = $state('');
  let mood = $state<Mood | null>(null);
  let tags = $state<string[]>([]);
  let tagInput = $state('');
  let tagHint = $state<string | null>(null);
  let highlightedTag = $state<string | null>(null);
  let highlightTimer: ReturnType<typeof setTimeout> | null = null;
  let tagInputEl = $state<HTMLInputElement | null>(null);
  let richEditorRef = $state<{ setMarkdownContent: (md: string) => void; getMarkdown: () => string; focus: () => void } | null>(null);

  let rawMode = $state(false);
  let focusMode = $state(false);
  let deleting = $state(false);
  let confirmingDelete = $state(false);
  let saveState = $state<SaveState>('idle');
  let saveError = $state<string | null>(null);

  // Track which date/entry snapshot is currently loaded and saved to prevent no-op HLC bumps & cursor jumps
  let loadedDate = '';
  let lastSavedSnapshot = '';
  let lastSavedEntryId: string | null = null;
  let lastKnownUpdatedHlc = '';
  let isHydrating = false;
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let activeSavePromise: Promise<void> | null = null;
  let savedFadeTimer: ReturnType<typeof setTimeout> | null = null;
  let metricsTimer: ReturnType<typeof setTimeout> | null = null;

  let metrics = $state<TextMetrics>({ words: 0, chars: 0, readMinutes: 0 });
  const isNearLimit = $derived(body.length >= 45_000 && body.length <= MAX_JOURNAL_BODY_CHARS);
  const isOverLimit = $derived(body.length > MAX_JOURNAL_BODY_CHARS);

  function scheduleMetricsUpdate(text: string, immediate = false) {
    if (metricsTimer) {
      clearTimeout(metricsTimer);
      metricsTimer = null;
    }
    if (immediate) {
      metrics = countWordsAndChars(text);
      return;
    }
    metricsTimer = setTimeout(() => {
      metricsTimer = null;
      metrics = countWordsAndChars(text);
    }, 250);
  }

  function buildSnapshot(t: string, b: string, m: Mood | null, tg: string[]): string {
    return JSON.stringify({
      title: t.trim(),
      body: b,
      mood: m,
      tags: tg,
    });
  }

  function hasAnyContent(t: string, b: string, m: Mood | null, tg: string[]): boolean {
    return Boolean(t.trim() || b.trim() || m || tg.length > 0);
  }

  function clearAutosaveTimer() {
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  }

  function hydrateFromEntry(date: string, nextEntry: JournalEntry | null) {
    isHydrating = true;
    clearAutosaveTimer();
    try {
      const nextTitle = nextEntry?.title ?? '';
      const nextBody = nextEntry?.body ?? '';
      const nextMood = nextEntry?.mood ?? null;
      const nextTags = (nextEntry?.tags ?? []).slice(0, MAX_TAGS);

      title = nextTitle;
      body = nextBody;
      scheduleMetricsUpdate(nextBody, true);
      mood = nextMood;
      tags = nextTags;
      tagInput = '';
      tagHint = null;
      highlightedTag = null;
      confirmingDelete = false;
      saveError = null;
      saveState = 'idle';

      loadedDate = date;
      lastSavedEntryId = nextEntry?.id ?? null;
      lastKnownUpdatedHlc = nextEntry?.updatedHlc ?? '';
      lastSavedSnapshot = buildSnapshot(nextTitle, nextBody, nextMood, nextTags);
    } finally {
      isHydrating = false;
    }
  }

  $effect(() => {
    const nextDate = localDate;
    const nextEntry = entry;
    const nextId = nextEntry?.id ?? null;
    const nextHlc = nextEntry?.updatedHlc ?? '';

    untrack(() => {
      if (nextDate !== loadedDate) {
        hydrateFromEntry(nextDate, nextEntry);
        return;
      }

      if (nextEntry === null) {
        // Remote deleted this entry while editor was idle
        if (lastSavedEntryId !== null && !hasUnsavedChanges()) {
          hydrateFromEntry(nextDate, null);
        }
        return;
      }

      // Echo from our own local auto-save: keep cursor & editor state untouched
      if (nextId === lastSavedEntryId && nextHlc === lastKnownUpdatedHlc) {
        return;
      }

      // Remote pull brought a newer or different entry for the currently open date
      if (!hasUnsavedChanges()) {
        hydrateFromEntry(nextDate, nextEntry);
        return;
      }

      // User is actively editing: preserve local draft, track remote metadata
      lastSavedEntryId = nextId;
      lastKnownUpdatedHlc = nextHlc;
    });
  });

  async function performSave(): Promise<void> {
    clearAutosaveTimer();

    const currentBody = body;
    if (currentBody.length > MAX_JOURNAL_BODY_CHARS) {
      saveState = 'too-long';
      saveError = `Melebihi batas ${MAX_JOURNAL_BODY_CHARS.toLocaleString('id-ID')} karakter.`;
      return;
    }

    const trimmedTitle = title.trim();
    const snapshot = buildSnapshot(trimmedTitle, currentBody, mood, tags);
    if (snapshot === lastSavedSnapshot) {
      if (saveState === 'dirty') saveState = 'idle';
      return;
    }

    // Don't create empty journal records when nothing has been saved yet
    if (!entry && lastSavedEntryId === null && !hasAnyContent(trimmedTitle, currentBody, mood, tags)) {
      saveState = 'idle';
      return;
    }

    saveState = 'saving';
    saveError = null;
    try {
      const saved = await onSave({
        title: trimmedTitle,
        body: currentBody,
        mood,
        tags: [...tags],
      });
      if (saved) {
        lastSavedEntryId = saved.id;
        lastKnownUpdatedHlc = saved.updatedHlc;
      }
      lastSavedSnapshot = snapshot;
      const latestSnapshot = buildSnapshot(title, body, mood, tags);
      if (latestSnapshot !== snapshot) {
        saveState = 'dirty';
      } else {
        saveState = 'saved';
        if (savedFadeTimer) clearTimeout(savedFadeTimer);
        savedFadeTimer = setTimeout(() => {
          if (saveState === 'saved') saveState = 'idle';
        }, 2400);
      }
    } catch (err) {
      saveState = 'error';
      saveError = err instanceof Error ? err.message : 'Gagal menyimpan otomatis';
    }
  }

  export function hasUnsavedChanges(): boolean {
    if (body.length > MAX_JOURNAL_BODY_CHARS) return true;
    const snapshot = buildSnapshot(title, body, mood, tags);
    return snapshot !== lastSavedSnapshot;
  }

  export function discardChanges(): void {
    clearAutosaveTimer();
    hydrateFromEntry(localDate, entry);
  }

  export async function flushSave(): Promise<void> {
    clearAutosaveTimer();
    if (activeSavePromise) {
      await activeSavePromise;
    }
    const p = performSave();
    activeSavePromise = p;
    try {
      await p;
    } finally {
      if (activeSavePromise === p) activeSavePromise = null;
    }
  }

  function scheduleAutosave() {
    if (isHydrating) return;

    if (body.length > MAX_JOURNAL_BODY_CHARS) {
      clearAutosaveTimer();
      saveState = 'too-long';
      saveError = `Melebihi batas ${MAX_JOURNAL_BODY_CHARS.toLocaleString('id-ID')} karakter.`;
      return;
    }

    const snapshot = buildSnapshot(title, body, mood, tags);
    if (snapshot === lastSavedSnapshot) {
      clearAutosaveTimer();
      if (saveState === 'dirty' || saveState === 'too-long') saveState = 'idle';
      return;
    }

    if (!entry && lastSavedEntryId === null && !hasAnyContent(title, body, mood, tags)) {
      clearAutosaveTimer();
      saveState = 'idle';
      return;
    }

    saveState = 'dirty';
    saveError = null;
    clearAutosaveTimer();

    if (!autoSaveEnabled) return;

    autosaveTimer = setTimeout(() => {
      void flushSave();
    }, AUTOSAVE_DELAY_MS);
  }

  function handleToggleAutoSave() {
    const next = !autoSaveEnabled;
    if (!next) {
      clearAutosaveTimer();
    }
    onToggleAutoSave?.(next);
    if (next && saveState === 'dirty') {
      void flushSave();
    }
  }

  function handleTitleInput() {
    scheduleAutosave();
  }

  function handleBodyChange(nextMarkdown: string) {
    body = nextMarkdown;
    scheduleMetricsUpdate(nextMarkdown);
    scheduleAutosave();
  }

  function handleMoodClick(nextMood: Mood) {
    mood = mood === nextMood ? null : nextMood;
    scheduleAutosave();
  }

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
      scheduleAutosave();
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
    scheduleAutosave();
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
    clearAutosaveTimer();
    deleting = true;
    try {
      await onDelete(entry);
      lastSavedEntryId = null;
      lastKnownUpdatedHlc = '';
      lastSavedSnapshot = buildSnapshot('', '', null, []);
      confirmingDelete = false;
      focusMode = false;
    } finally {
      deleting = false;
    }
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void flushSave();
      return;
    }
    if (e.key === 'Escape' && focusMode && !e.defaultPrevented) {
      e.preventDefault();
      focusMode = false;
    }
  }

  function handleBeforeUnload(e: BeforeUnloadEvent) {
    if (!hasUnsavedChanges()) {
      onFlushSync?.();
      return;
    }
    if (autoSaveEnabled) {
      void flushSave().finally(() => onFlushSync?.());
    } else {
      e.preventDefault();
      e.returnValue = '';
    }
  }

  function handleVisibilityHidden() {
    if (autoSaveEnabled && saveState === 'dirty') {
      void flushSave().finally(() => onFlushSync?.());
    } else {
      onFlushSync?.();
    }
  }

  let editorLoadPromise: Promise<void> | null = null;
  let isLoadingEditor = $state(false);
  let shouldFocusAfterLoad = false;

  function loadRichEditor(focusAfter = false): Promise<void> {
    if (focusAfter) shouldFocusAfterLoad = true;
    if (RichMarkdownEditor) {
      if (shouldFocusAfterLoad) {
        shouldFocusAfterLoad = false;
        queueMicrotask(() => richEditorRef?.focus());
      }
      return Promise.resolve();
    }
    if (!editorLoadPromise) {
      isLoadingEditor = true;
      editorLoadPromise = import('./RichMarkdownEditor.svelte')
        .then((mod) => {
          RichMarkdownEditor = mod.default as RichEditorComponent;
          if (shouldFocusAfterLoad) {
            shouldFocusAfterLoad = false;
            queueMicrotask(() => richEditorRef?.focus());
          }
        })
        .catch(() => {
          editorLoadPromise = null;
        })
        .finally(() => {
          isLoadingEditor = false;
        });
    }
    return editorLoadPromise;
  }

  onMount(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => void loadRichEditor(false), { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => void loadRichEditor(false), 1200);
    return () => window.clearTimeout(timer);
  });

  onDestroy(() => {
    clearAutosaveTimer();
    if (savedFadeTimer) clearTimeout(savedFadeTimer);
    if (highlightTimer) clearTimeout(highlightTimer);
    if (metricsTimer) clearTimeout(metricsTimer);
    if (autoSaveEnabled && saveState === 'dirty') {
      void performSave();
    }
  });
</script>

<svelte:window
  onkeydown={handleGlobalKeydown}
  onbeforeunload={handleBeforeUnload}
  onvisibilitychange={() => {
    if (document.visibilityState === 'hidden') handleVisibilityHidden();
  }}
/>

<div
  class={focusMode
    ? 'fixed inset-0 z-50 flex flex-col overflow-hidden px-3 py-4 sm:px-8 sm:py-6'
    : 'min-w-0 max-w-full space-y-4'}
  style={focusMode ? 'background: var(--bg-canvas);' : ''}
>
  <div class={focusMode ? 'mx-auto flex h-full w-full min-w-0 max-w-3xl flex-col gap-4' : 'min-w-0 max-w-full space-y-4'}>
    {#if focusMode}
      <div class="flex items-center justify-between gap-2">
        <div class="flex flex-wrap gap-1.5">
          {#each MOODS as m (m.key)}
            <button
              type="button"
              onclick={() => handleMoodClick(m.key)}
              class="focus-ring rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
              style={mood === m.key
                ? 'background: var(--accent-sage-soft); border-color: var(--accent-sage); color: var(--accent-sage);'
                : 'background: transparent; border-color: var(--border-hairline); color: var(--ink-muted);'}
            >
              {m.label}
            </button>
          {/each}
        </div>
        <button
          type="button"
          onclick={() => (focusMode = false)}
          class="focus-ring inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium cursor-pointer"
          style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);"
        >
          <Minimize2 class="h-3.5 w-3.5" />
          <span>Keluar Fokus</span>
        </button>
      </div>
    {:else}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap gap-1.5">
          {#each MOODS as m (m.key)}
            <button
              type="button"
              onclick={() => handleMoodClick(m.key)}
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
                aria-busy={deleting}
                onclick={handleDelete}
                title="Konfirmasi hapus catatan"
                aria-label="Konfirmasi hapus catatan"
                class="focus-ring relative inline-flex h-7 items-center justify-center rounded-md px-2 text-xs font-medium cursor-pointer disabled:opacity-70"
                style="background: var(--accent-terracotta); color: #fff;"
              >
                <span class={`inline-flex items-center gap-1 ${deleting ? 'invisible' : ''}`}>
                  <Check class="h-3.5 w-3.5" />
                  <span>Yakin</span>
                </span>
                {#if deleting}
                  <span class="absolute inset-0 flex items-center justify-center">
                    <Spinner class="h-3.5 w-3.5" />
                  </span>
                {/if}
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
    {/if}

    <input
      type="text"
      bind:value={title}
      oninput={handleTitleInput}
      placeholder="Judul hari ini…"
      class={`font-serif-editorial w-full border-0 border-b bg-transparent pb-2 font-medium outline-none placeholder:opacity-45 ${focusMode ? 'text-3xl sm:text-4xl' : 'text-2xl'}`}
      style="border-color: var(--border-hairline); color: var(--ink-primary);"
    />

    {#if !RichMarkdownEditor}
      <div
        role="button"
        tabindex="0"
        onpointerdown={() => void loadRichEditor(true)}
        onclick={() => void loadRichEditor(true)}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void loadRichEditor(true);
          }
        }}
        class={`w-full rounded-xl border p-4 text-left transition-colors cursor-text ${focusMode ? 'min-h-[60vh]' : 'min-h-[260px]'}`}
        style="border-color: var(--border-hairline); background: var(--bg-canvas);"
        aria-busy={isLoadingEditor}
        aria-label="Buka editor catatan jurnal"
      >
        {#if body.trim()}
          <div
            class="line-clamp-[10] whitespace-pre-wrap text-[15px] leading-[1.72] opacity-85"
            style="color: var(--ink-primary);"
          >
            {body}
          </div>
          <p class="mt-3 text-[11px]" style="color: var(--ink-muted);">
            Klik untuk mengedit…
          </p>
        {:else}
          <div class="animate-pulse">
            <div class="mb-3 h-7 w-2/3 rounded-lg opacity-60" style="background: var(--bg-subtle);"></div>
            <div class="space-y-2.5 pt-2">
              <div class="h-4 w-full rounded opacity-50" style="background: var(--bg-subtle);"></div>
              <div class="h-4 w-11/12 rounded opacity-45" style="background: var(--bg-subtle);"></div>
              <div class="h-4 w-3/4 rounded opacity-40" style="background: var(--bg-subtle);"></div>
            </div>
          </div>
        {/if}
      </div>
    {:else}
      <RichMarkdownEditor
        bind:this={richEditorRef}
        value={body}
        {rawMode}
        {focusMode}
        onChange={handleBodyChange}
        onToggleRaw={() => (rawMode = !rawMode)}
        onToggleFocus={() => (focusMode = !focusMode)}
        onSaveShortcut={() => void flushSave()}
      />
    {/if}

    {#if !focusMode}
      <div class="min-w-0 space-y-1.5">
        <div
          role="presentation"
          onclick={() => tagInputEl?.focus()}
          class="flex min-h-[38px] min-w-0 flex-wrap items-center gap-1.5 rounded-xl border px-3 py-1.5 transition-colors cursor-text"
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
            class="min-w-[96px] flex-1 bg-transparent py-0.5 text-xs outline-none placeholder:opacity-50 disabled:cursor-not-allowed"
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

        {#if tagHint}
          <p role="status" class="px-1 text-[11px]" style="color: var(--accent-terracotta);">
            {tagHint}
          </p>
        {/if}
      </div>
    {/if}

    <!-- Auto-save toggle, manual save (when OFF), status & word count footer -->
    <div class="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]" style="color: var(--ink-muted);">
      <div class="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          role="switch"
          aria-checked={autoSaveEnabled}
          aria-label="Aktifkan atau matikan simpan otomatis"
          onclick={handleToggleAutoSave}
          title={autoSaveEnabled ? 'Matikan auto-save' : 'Aktifkan auto-save'}
          class="focus-ring inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer"
          style={autoSaveEnabled
            ? 'border-color: var(--accent-sage); background: var(--accent-sage-soft); color: var(--accent-sage);'
            : 'border-color: var(--border-hairline); background: transparent; color: var(--ink-muted);'}
        >
          <span
            class="relative inline-flex h-3 w-5 shrink-0 items-center rounded-full transition-colors"
            style={autoSaveEnabled ? 'background: var(--accent-sage);' : 'background: var(--border-hairline);'}
          >
            <span
              class={`inline-block h-2 w-2 rounded-full bg-white transition-transform ${autoSaveEnabled ? 'translate-x-2.5' : 'translate-x-0.5'}`}
            ></span>
          </span>
          <span>Auto-save {autoSaveEnabled ? 'ON' : 'OFF'}</span>
        </button>

        {#if !autoSaveEnabled}
          <button
            type="button"
            disabled={saveState === 'saving' || isOverLimit || saveState === 'idle' || saveState === 'saved'}
            aria-busy={saveState === 'saving'}
            onclick={() => void flushSave()}
            title="Simpan jurnal sekarang (Ctrl+S)"
            aria-label="Simpan jurnal sekarang"
            class="focus-ring relative inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={saveState === 'dirty' || saveState === 'error'
              ? 'background: var(--ink-primary); color: var(--bg-surface);'
              : 'background: var(--bg-subtle); color: var(--ink-secondary);'}
          >
            <span class={`inline-flex items-center gap-1 ${saveState === 'saving' ? 'invisible' : ''}`}>
              <Save class="h-3 w-3" />
              <span>Simpan</span>
            </span>
            {#if saveState === 'saving'}
              <span class="absolute inset-0 flex items-center justify-center">
                <Spinner class="h-3 w-3" />
              </span>
            {/if}
          </button>
        {/if}

        <div class="flex items-center gap-1.5" role="status" aria-live="polite">
          {#if saveState === 'saving'}
            <Loader2 class="h-3 w-3 animate-spin" style="color: var(--ink-muted);" />
            <span>{autoSaveEnabled ? 'Menyimpan otomatis…' : 'Menyimpan…'}</span>
          {:else if saveState === 'saved'}
            <Check class="h-3 w-3" style="color: var(--accent-sage);" />
            <span style="color: var(--accent-sage);">
              {autoSaveEnabled ? 'Tersimpan otomatis' : 'Tersimpan'}
            </span>
          {:else if saveState === 'dirty'}
            <span class="h-1.5 w-1.5 rounded-full" style="background: var(--accent-amber);"></span>
            <span>Perubahan belum disimpan</span>
          {:else if saveState === 'too-long' || isOverLimit}
            <AlertCircle class="h-3 w-3" style="color: var(--accent-terracotta);" />
            <span style="color: var(--accent-terracotta);">
              {saveError ?? `Melebihi batas ${MAX_JOURNAL_BODY_CHARS.toLocaleString('id-ID')} karakter`}
            </span>
          {:else if saveState === 'error'}
            <AlertCircle class="h-3 w-3" style="color: var(--accent-terracotta);" />
            <span style="color: var(--accent-terracotta);">{saveError ?? 'Gagal menyimpan'}</span>
            <button
              type="button"
              onclick={() => void flushSave()}
              class="underline cursor-pointer"
              style="color: var(--accent-terracotta);"
            >
              Coba lagi
            </button>
          {:else if rawMode}
            <span>Mode Raw Markdown</span>
          {:else if !autoSaveEnabled}
            <span>Simpan manual · Ctrl+S</span>
          {:else}
            <span>Ctrl+S untuk simpan segera</span>
          {/if}
        </div>
      </div>

      <div class="tabular-nums flex items-center gap-2">
        {#if isNearLimit || isOverLimit}
          <span style="color: var(--accent-terracotta);">
            {body.length.toLocaleString('id-ID')}/{MAX_JOURNAL_BODY_CHARS.toLocaleString('id-ID')} karakter
          </span>
        {/if}
        {#if metrics.words > 0}
          <span>{metrics.words.toLocaleString('id-ID')} kata · {metrics.readMinutes} mnt baca</span>
        {:else}
          <span>0 kata</span>
        {/if}
      </div>
    </div>
  </div>
</div>

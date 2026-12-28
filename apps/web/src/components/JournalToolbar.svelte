<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import {
    Bold,
    CheckSquare,
    ChevronLeft,
    ChevronRight,
    Code,
    Code2,
    Columns3,
    FileCode2,
    Heading1,
    Heading2,
    Heading3,
    Highlighter,
    Italic,
    Link2,
    List,
    ListOrdered,
    Maximize2,
    Minimize2,
    Minus,
    Quote,
    Redo2,
    Rows3,
    Strikethrough,
    Table2,
    Trash2,
    Undo2,
    Unlink,
    X,
    Check,
    ExternalLink,
  } from 'lucide-svelte';

  interface Props {
    editor: Editor | null;
    rawMode: boolean;
    focusMode: boolean;
    canUndo: boolean;
    canRedo: boolean;
    isInTable: boolean;
    onToggleRaw: () => void;
    onToggleFocus: () => void;
    activeStateTick: number;
  }

  let {
    editor,
    rawMode,
    focusMode,
    canUndo,
    canRedo,
    isInTable,
    onToggleRaw,
    onToggleFocus,
    activeStateTick,
  }: Props = $props();

  let showLinkPopover = $state(false);
  let linkUrl = $state('');
  let linkInputEl = $state<HTMLInputElement | null>(null);
  let toolbarEl = $state<HTMLDivElement | null>(null);
  let canScrollLeft = $state(false);
  let canScrollRight = $state(false);

  function updateScrollHints() {
    if (!toolbarEl) {
      canScrollLeft = false;
      canScrollRight = false;
      return;
    }
    const maxScroll = toolbarEl.scrollWidth - toolbarEl.clientWidth;
    canScrollLeft = toolbarEl.scrollLeft > 2;
    canScrollRight = maxScroll - toolbarEl.scrollLeft > 2;
  }

  function scrollToolbar(direction: -1 | 1) {
    if (!toolbarEl) return;
    const step = Math.max(120, Math.round(toolbarEl.clientWidth * 0.75));
    toolbarEl.scrollBy({ left: direction * step, behavior: 'smooth' });
  }

  $effect(() => {
    const el = toolbarEl;
    if (!el) return;
    updateScrollHints();
    const ro = new ResizeObserver(updateScrollHints);
    ro.observe(el);
    return () => ro.disconnect();
  });

  function preventFocusLoss(e: MouseEvent) {
    e.preventDefault();
  }

  function isActive(name: string, attrs?: Record<string, unknown>): boolean {
    activeStateTick;
    if (!editor || rawMode) return false;
    return attrs ? editor.isActive(name, attrs) : editor.isActive(name);
  }

  function openLinkPopover() {
    if (!editor || rawMode) return;
    const prev = editor.getAttributes('link').href as string | undefined;
    linkUrl = prev ?? '';
    showLinkPopover = !showLinkPopover;
    if (showLinkPopover) {
      queueMicrotask(() => linkInputEl?.focus());
    }
  }

  function normalizeUrl(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  }

  function applyLink(e?: SubmitEvent) {
    e?.preventDefault();
    if (!editor) return;
    const url = normalizeUrl(linkUrl);
    if (!url) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }
    showLinkPopover = false;
    linkUrl = '';
  }

  function removeLink() {
    if (!editor) return;
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    showLinkPopover = false;
    linkUrl = '';
  }

  function openCurrentLink() {
    const url = normalizeUrl(linkUrl);
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function handleLinkKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      showLinkPopover = false;
      editor?.chain().focus().run();
    }
  }

  const disabledFormat = $derived(rawMode || !editor);

  function btnStyle(active: boolean): string {
    return active
      ? 'background: var(--accent-terracotta-soft); color: var(--accent-terracotta);'
      : 'color: var(--ink-secondary);';
  }
</script>

<div class="relative min-w-0 max-w-full border-b" style="border-color: var(--border-hairline);">
  <div class="flex min-w-0 max-w-full items-center justify-between gap-1 px-1.5 py-1.5">
    <div class="relative min-w-0 flex-1 overflow-hidden">
      {#if canScrollLeft}
        <div
          class="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center pr-3"
          style="background: linear-gradient(to right, var(--bg-surface) 58%, transparent);"
        >
          <button
            type="button"
            onmousedown={preventFocusLoss}
            onclick={() => scrollToolbar(-1)}
            title="Geser toolbar ke kiri"
            aria-label="Geser toolbar ke kiri"
            class="focus-ring pointer-events-auto inline-flex h-8 w-6 items-center justify-center rounded-md transition-colors cursor-pointer hover:bg-[var(--bg-hover)] sm:h-7"
            style="color: var(--ink-secondary); background: var(--bg-surface);"
          >
            <ChevronLeft class="h-4 w-4" />
          </button>
        </div>
      {/if}

      <div
        bind:this={toolbarEl}
        onscroll={updateScrollHints}
        class="no-scrollbar toolbar-scroll flex w-full min-w-0 items-center gap-0.5"
        role="toolbar"
        aria-label="Alat format jurnal"
      >
      <!-- Undo / Redo -->
      <button
        type="button"
        disabled={disabledFormat || !canUndo}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().undo().run()}
        title="Urungkan (Ctrl+Z)"
        aria-label="Urungkan"
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style="color: var(--ink-secondary);"
      >
        <Undo2 class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat || !canRedo}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().redo().run()}
        title="Ulangi (Ctrl+Y)"
        aria-label="Ulangi"
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style="color: var(--ink-secondary);"
      >
        <Redo2 class="h-3.5 w-3.5" />
      </button>

      <span class="mx-1 h-4 w-px shrink-0" style="background: var(--border-hairline);"></span>

      <!-- Headings -->
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
        title="Judul Besar (# )"
        aria-label="Heading 1"
        aria-pressed={isActive('heading', { level: 1 })}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('heading', { level: 1 }))}
      >
        <Heading1 class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
        title="Subjudul (## )"
        aria-label="Heading 2"
        aria-pressed={isActive('heading', { level: 2 })}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('heading', { level: 2 }))}
      >
        <Heading2 class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
        title="Subjudul Kecil (### )"
        aria-label="Heading 3"
        aria-pressed={isActive('heading', { level: 3 })}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('heading', { level: 3 }))}
      >
        <Heading3 class="h-3.5 w-3.5" />
      </button>

      <span class="mx-1 h-4 w-px shrink-0" style="background: var(--border-hairline);"></span>

      <!-- Inline marks -->
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleBold().run()}
        title="Tebal (Ctrl+B / **teks**)"
        aria-label="Tebal"
        aria-pressed={isActive('bold')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('bold'))}
      >
        <Bold class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleItalic().run()}
        title="Miring (Ctrl+I / *teks*)"
        aria-label="Miring"
        aria-pressed={isActive('italic')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('italic'))}
      >
        <Italic class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleStrike().run()}
        title="Coret (~~teks~~)"
        aria-label="Coret"
        aria-pressed={isActive('strike')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('strike'))}
      >
        <Strikethrough class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleHighlight().run()}
        title="Sorot hangat (==teks==)"
        aria-label="Sorot"
        aria-pressed={isActive('highlight')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('highlight'))}
      >
        <Highlighter class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleCode().run()}
        title="Kode sebaris (`kode`)"
        aria-label="Kode sebaris"
        aria-pressed={isActive('code')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('code'))}
      >
        <Code class="h-3.5 w-3.5" />
      </button>

      <span class="mx-1 h-4 w-px shrink-0" style="background: var(--border-hairline);"></span>

      <!-- Lists & blocks -->
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleBulletList().run()}
        title="Daftar poin (- )"
        aria-label="Daftar poin"
        aria-pressed={isActive('bulletList')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('bulletList'))}
      >
        <List class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleOrderedList().run()}
        title="Daftar bernomor (1. )"
        aria-label="Daftar bernomor"
        aria-pressed={isActive('orderedList')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('orderedList'))}
      >
        <ListOrdered class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleTaskList().run()}
        title="Checklist tugas (- [ ] )"
        aria-label="Checklist tugas"
        aria-pressed={isActive('taskList')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('taskList'))}
      >
        <CheckSquare class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleBlockquote().run()}
        title="Kutipan (> )"
        aria-label="Kutipan"
        aria-pressed={isActive('blockquote')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('blockquote'))}
      >
        <Quote class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().setHorizontalRule().run()}
        title="Garis pemisah (---)"
        aria-label="Garis pemisah"
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style="color: var(--ink-secondary);"
      >
        <Minus class="h-3.5 w-3.5" />
      </button>

      <span class="mx-1 h-4 w-px shrink-0" style="background: var(--border-hairline);"></span>

      <!-- Link, Code block, Table -->
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={openLinkPopover}
        title="Tautan / Link"
        aria-label="Tautan"
        aria-pressed={isActive('link') || showLinkPopover}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('link') || showLinkPopover)}
      >
        <Link2 class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().toggleCodeBlock().run()}
        title="Blok kode (```)"
        aria-label="Blok kode"
        aria-pressed={isActive('codeBlock')}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isActive('codeBlock'))}
      >
        <Code2 class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={disabledFormat}
        onmousedown={preventFocusLoss}
        onclick={() =>
          editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        title="Sisip tabel 3×3"
        aria-label="Sisip tabel"
        aria-pressed={isInTable}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
        style={btnStyle(isInTable)}
      >
        <Table2 class="h-3.5 w-3.5" />
      </button>
      </div>

      {#if canScrollRight}
        <div
          class="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center pl-3"
          style="background: linear-gradient(to left, var(--bg-surface) 58%, transparent);"
        >
          <button
            type="button"
            onmousedown={preventFocusLoss}
            onclick={() => scrollToolbar(1)}
            title="Geser toolbar ke kanan"
            aria-label="Geser toolbar ke kanan"
            class="focus-ring pointer-events-auto inline-flex h-8 w-6 items-center justify-center rounded-md transition-colors cursor-pointer hover:bg-[var(--bg-hover)] sm:h-7"
            style="color: var(--ink-secondary); background: var(--bg-surface);"
          >
            <ChevronRight class="h-4 w-4" />
          </button>
        </div>
      {/if}
    </div>

    <!-- Mode toggles pinned right -->
    <div class="flex shrink-0 items-center gap-0.5 border-l pl-1" style="border-color: var(--border-hairline);">
      <button
        type="button"
        onmousedown={preventFocusLoss}
        onclick={() => {
          showLinkPopover = false;
          onToggleRaw();
        }}
        title={rawMode ? 'Kembali ke mode visual (WYSIWYG)' : 'Lihat / edit Raw Markdown'}
        aria-label={rawMode ? 'Mode visual' : 'Mode Raw Markdown'}
        aria-pressed={rawMode}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
        style={btnStyle(rawMode)}
      >
        <FileCode2 class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onmousedown={preventFocusLoss}
        onclick={() => {
          showLinkPopover = false;
          onToggleFocus();
        }}
        title={focusMode ? 'Keluar Mode Fokus (Esc)' : 'Mode Fokus (layar penuh)'}
        aria-label={focusMode ? 'Keluar Mode Fokus' : 'Mode Fokus'}
        aria-pressed={focusMode}
        class="focus-ring inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
        style={btnStyle(focusMode)}
      >
        {#if focusMode}
          <Minimize2 class="h-3.5 w-3.5" />
        {:else}
          <Maximize2 class="h-3.5 w-3.5" />
        {/if}
      </button>
    </div>
  </div>

  <!-- Contextual Table Controls when cursor is inside a table -->
  {#if isInTable && !rawMode}
    <div
      class="flex flex-wrap items-center gap-1 border-t px-2 py-1 text-[11px]"
      style="border-color: var(--border-hairline); background: var(--bg-subtle); color: var(--ink-secondary);"
    >
      <span class="mr-1 font-medium" style="color: var(--ink-muted);">Tabel:</span>
      <button
        type="button"
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().addRowAfter().run()}
        class="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 cursor-pointer hover:bg-[var(--bg-hover)]"
      >
        <Rows3 class="h-3 w-3" />
        <span>+ Baris</span>
      </button>
      <button
        type="button"
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().deleteRow().run()}
        class="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 cursor-pointer hover:bg-[var(--bg-hover)]"
      >
        <span>− Baris</span>
      </button>
      <button
        type="button"
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().addColumnAfter().run()}
        class="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 cursor-pointer hover:bg-[var(--bg-hover)]"
      >
        <Columns3 class="h-3 w-3" />
        <span>+ Kolom</span>
      </button>
      <button
        type="button"
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().deleteColumn().run()}
        class="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 cursor-pointer hover:bg-[var(--bg-hover)]"
      >
        <span>− Kolom</span>
      </button>
      <button
        type="button"
        onmousedown={preventFocusLoss}
        onclick={() => editor?.chain().focus().deleteTable().run()}
        class="focus-ring ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 cursor-pointer hover:bg-[var(--accent-terracotta-soft)]"
        style="color: var(--accent-terracotta);"
      >
        <Trash2 class="h-3 w-3" />
        <span>Hapus</span>
      </button>
    </div>
  {/if}

  <!-- Inline Link Popover -->
  {#if showLinkPopover && !rawMode}
    <form
      onsubmit={applyLink}
      class="flex flex-wrap items-center gap-1.5 border-t px-2.5 py-2"
      style="border-color: var(--border-hairline); background: var(--bg-subtle);"
    >
      <Link2 class="h-3.5 w-3.5 shrink-0" style="color: var(--ink-muted);" />
      <input
        bind:this={linkInputEl}
        type="text"
        bind:value={linkUrl}
        onkeydown={handleLinkKeydown}
        placeholder="https://contoh.com"
        aria-label="URL tautan"
        class="min-w-0 flex-1 rounded-lg border px-2.5 py-1 text-xs outline-none"
        style="border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-primary);"
      />
      {#if linkUrl.trim()}
        <button
          type="button"
          onclick={openCurrentLink}
          title="Buka tautan di tab baru"
          aria-label="Buka tautan"
          class="focus-ring inline-flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer hover:bg-[var(--bg-hover)]"
          style="color: var(--ink-secondary);"
        >
          <ExternalLink class="h-3.5 w-3.5" />
        </button>
      {/if}
      {#if isActive('link')}
        <button
          type="button"
          onclick={removeLink}
          title="Hapus tautan"
          aria-label="Hapus tautan"
          class="focus-ring inline-flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer hover:bg-[var(--accent-terracotta-soft)]"
          style="color: var(--accent-terracotta);"
        >
          <Unlink class="h-3.5 w-3.5" />
        </button>
      {/if}
      <button
        type="submit"
        title="Terapkan tautan"
        aria-label="Terapkan tautan"
        class="focus-ring inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium cursor-pointer"
        style="background: var(--ink-primary); color: var(--bg-surface);"
      >
        <Check class="h-3.5 w-3.5" />
        <span>Pasang</span>
      </button>
      <button
        type="button"
        onclick={() => {
          showLinkPopover = false;
          editor?.chain().focus().run();
        }}
        title="Tutup"
        aria-label="Tutup input tautan"
        class="focus-ring inline-flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer hover:bg-[var(--bg-hover)]"
        style="color: var(--ink-muted);"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </form>
  {/if}
</div>

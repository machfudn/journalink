<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { Editor } from '@tiptap/core';
  import StarterKit from '@tiptap/starter-kit';
  import Placeholder from '@tiptap/extension-placeholder';
  import Highlight from '@tiptap/extension-highlight';
  import TaskList from '@tiptap/extension-task-list';
  import TaskItem from '@tiptap/extension-task-item';
  import Link from '@tiptap/extension-link';
  import Table from '@tiptap/extension-table';
  import TableRow from '@tiptap/extension-table-row';
  import TableHeader from '@tiptap/extension-table-header';
  import TableCell from '@tiptap/extension-table-cell';
  import { Markdown } from 'tiptap-markdown';
  import { normalizeHighlightMarkdown } from '../lib/markdown.js';
  import JournalToolbar from './JournalToolbar.svelte';

  interface Props {
    value: string;
    placeholder?: string;
    rawMode: boolean;
    focusMode: boolean;
    onChange: (markdown: string) => void;
    onToggleRaw: () => void;
    onToggleFocus: () => void;
    onSaveShortcut?: () => void;
  }

  let {
    value,
    placeholder = 'Apa yang terjadi hari ini? Tulis dengan bebas — mendukung Markdown (#, -, [ ], **tebal**, ==sorot==, tabel).',
    rawMode,
    focusMode,
    onChange,
    onToggleRaw,
    onToggleFocus,
    onSaveShortcut,
  }: Props = $props();

  let editorMountEl = $state<HTMLDivElement | null>(null);
  let rawTextareaEl = $state<HTMLTextAreaElement | null>(null);
  let editor = $state<Editor | null>(null);
  let activeStateTick = $state(0);
  let canUndo = $state(false);
  let canRedo = $state(false);
  let isInTable = $state(false);

  // Tracks the last markdown emitted by this editor so we never re-hydrate on our own edits
  let lastEmittedMarkdown = '';
  let isApplyingExternal = false;

  /**
   * Custom Highlight extension that serializes/parses `==text==` natively in Markdown
   * while keeping `html: false` (strict XSS safety).
   */
  const JournalHighlight = Highlight.extend({
    addStorage() {
      return {
        markdown: {
          serialize: {
            open: '==',
            close: '==',
            mixable: true,
            expelEnclosingWhitespace: true,
          },
          parse: {
            setup(markdownit: any) {
              if (!markdownit?.inline?.ruler) return;
              const ruleName = 'journalink_mark';
              // Avoid duplicate registration
              if (markdownit.inline.ruler.__rules__?.some((r: any) => r.name === ruleName)) return;

              markdownit.inline.ruler.before('emphasis', ruleName, (state: any, silent: boolean) => {
                const start = state.pos;
                if (state.src.charCodeAt(start) !== 0x3d /* = */) return false;
                if (state.src.charCodeAt(start + 1) !== 0x3d /* = */) return false;
                // Ignore ===
                if (state.src.charCodeAt(start + 2) === 0x3d) return false;

                const end = state.src.indexOf('==', start + 2);
                if (end === -1 || end === start + 2) return false;

                const content = state.src.slice(start + 2, end);
                if (!content.trim()) return false;

                if (!silent) {
                  const openToken = state.push('mark_open', 'mark', 1);
                  openToken.markup = '==';

                  const prevPos = state.pos;
                  const prevMax = state.posMax;
                  state.pos = start + 2;
                  state.posMax = end;
                  state.md.inline.tokenize(state);
                  state.pos = prevPos;
                  state.posMax = prevMax;

                  const closeToken = state.push('mark_close', 'mark', -1);
                  closeToken.markup = '==';
                }

                state.pos = end + 2;
                return true;
              });
            },
          },
        },
      };
    },
  });

  function readMarkdown(instance: Editor): string {
    const raw = (instance.storage as { markdown?: { getMarkdown: () => string } }).markdown?.getMarkdown() ?? '';
    return normalizeHighlightMarkdown(raw);
  }

  function syncToolbarState(instance: Editor) {
    untrack(() => {
      const nextUndo = instance.can().undo();
      const nextRedo = instance.can().redo();
      const nextInTable = instance.isActive('table');
      if (canUndo !== nextUndo) canUndo = nextUndo;
      if (canRedo !== nextRedo) canRedo = nextRedo;
      if (isInTable !== nextInTable) isInTable = nextInTable;
      activeStateTick += 1;
    });
  }

  function autoResizeRaw() {
    if (!rawTextareaEl) return;
    rawTextareaEl.style.height = 'auto';
    rawTextareaEl.style.height = `${Math.max(220, rawTextareaEl.scrollHeight)}px`;
  }

  export function setMarkdownContent(markdown: string, skipEqualityCheck = false) {
    lastEmittedMarkdown = markdown;
    if (rawMode && rawTextareaEl) {
      queueMicrotask(autoResizeRaw);
    }
    if (!editor) return;
    if (!skipEqualityCheck) {
      const current = readMarkdown(editor);
      if (current === markdown) return;
    }
    isApplyingExternal = true;
    try {
      editor.commands.setContent(markdown, false);
      syncToolbarState(editor);
    } finally {
      isApplyingExternal = false;
    }
  }

  export function getMarkdown(): string {
    if (rawMode) return value;
    if (!editor) return value;
    return readMarkdown(editor);
  }

  export function focus() {
    if (rawMode) {
      rawTextareaEl?.focus();
    } else {
      editor?.commands.focus('end');
    }
  }

  function handleRawInput(e: Event) {
    const next = (e.currentTarget as HTMLTextAreaElement).value;
    lastEmittedMarkdown = next;
    onChange(next);
    autoResizeRaw();
  }

  function handleRawKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSaveShortcut?.();
    }
  }

  function handleWrapperKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSaveShortcut?.();
    }
  }

  onMount(() => {
    if (!editorMountEl) return;

    const instance = new Editor({
      element: editorMountEl,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
        }),
        Placeholder.configure({
          placeholder,
        }),
        JournalHighlight.configure({
          multicolor: false,
        }),
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        Link.configure({
          openOnClick: false,
          autolink: true,
          HTMLAttributes: {
            rel: 'noopener noreferrer nofollow',
            target: '_blank',
          },
        }),
        Table.configure({
          resizable: false,
        }),
        TableRow,
        TableHeader,
        TableCell,
        Markdown.configure({
          html: false,
          tightLists: true,
          bulletListMarker: '-',
          breaks: true,
          transformPastedText: true,
          transformCopiedText: true,
        }),
      ],
      content: value,
      editorProps: {
        attributes: {
          class: `journal-prose ${focusMode ? 'journal-prose-focus' : ''}`,
          spellcheck: 'true',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Isi catatan jurnal',
        },
      },
      onUpdate: ({ editor: ed }) => {
        if (isApplyingExternal) return;
        const md = readMarkdown(ed);
        lastEmittedMarkdown = md;
        onChange(md);
        syncToolbarState(ed);
      },
      onSelectionUpdate: ({ editor: ed }) => {
        if (isApplyingExternal) return;
        syncToolbarState(ed);
      },
      onTransaction: ({ editor: ed }) => {
        if (isApplyingExternal) return;
        untrack(() => {
          const nextUndo = ed.can().undo();
          const nextRedo = ed.can().redo();
          const nextInTable = ed.isActive('table');
          if (canUndo !== nextUndo) canUndo = nextUndo;
          if (canRedo !== nextRedo) canRedo = nextRedo;
          if (isInTable !== nextInTable) isInTable = nextInTable;
        });
      },
    });

    lastEmittedMarkdown = value;
    editor = instance;
    syncToolbarState(instance);
  });

  // Sync external `value` changes (e.g., switching dates, restoring conflict)
  $effect(() => {
    const incoming = value;
    untrack(() => {
      if (incoming !== lastEmittedMarkdown) {
        setMarkdownContent(incoming, true);
      }
    });
  });

  // Update ProseMirror class when Focus Mode toggles
  $effect(() => {
    const isFocus = focusMode;
    untrack(() => {
      if (!editor) return;
      editor.setOptions({
        editorProps: {
          attributes: {
            class: `journal-prose ${isFocus ? 'journal-prose-focus' : ''}`,
            spellcheck: 'true',
            role: 'textbox',
            'aria-multiline': 'true',
            'aria-label': 'Isi catatan jurnal',
          },
        },
      });
    });
  });

  // When toggling back from Raw Mode -> WYSIWYG, hydrate TipTap with latest raw markdown
  $effect(() => {
    const isRaw = rawMode;
    untrack(() => {
      if (isRaw) {
        queueMicrotask(() => {
          autoResizeRaw();
          rawTextareaEl?.focus();
        });
      } else if (editor) {
        const current = readMarkdown(editor);
        if (current !== value) {
          isApplyingExternal = true;
          try {
            editor.commands.setContent(value, false);
            lastEmittedMarkdown = value;
            syncToolbarState(editor);
          } finally {
            isApplyingExternal = false;
          }
        }
        queueMicrotask(() => editor?.commands.focus());
      }
    });
  });

  onDestroy(() => {
    editor?.destroy();
    editor = null;
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  onkeydown={handleWrapperKeydown}
  class={focusMode
    ? 'flex min-h-0 min-w-0 max-w-full flex-1 flex-col rounded-2xl border'
    : 'min-w-0 max-w-full overflow-hidden rounded-xl border transition-colors'}
  style="border-color: var(--border-hairline); background: var(--bg-surface);"
>
  <JournalToolbar
    {editor}
    {rawMode}
    {focusMode}
    {canUndo}
    {canRedo}
    {isInTable}
    {activeStateTick}
    {onToggleRaw}
    {onToggleFocus}
  />

  <div class={focusMode ? 'min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-7 sm:py-5' : 'min-w-0 px-3 py-3 sm:px-3.5'}>
    <!-- WYSIWYG container (kept mounted so TipTap history stays intact) -->
    <div bind:this={editorMountEl} class={rawMode ? 'hidden' : 'block'}></div>

    {#if rawMode}
      <textarea
        bind:this={rawTextareaEl}
        {value}
        oninput={handleRawInput}
        onkeydown={handleRawKeydown}
        placeholder={placeholder}
        spellcheck="false"
        aria-label="Editor Raw Markdown"
        class={`w-full resize-none bg-transparent font-mono text-[13px] leading-relaxed outline-none placeholder:opacity-50 ${focusMode ? 'min-h-[calc(100dvh-280px)]' : 'min-h-[220px]'}`}
        style="color: var(--ink-primary);"
      ></textarea>
    {/if}
  </div>
</div>

<script lang="ts">
  import { onMount } from 'svelte';
  import { AlertTriangle, CloudUpload, X } from 'lucide-svelte';
  import Spinner from './Spinner.svelte';

  interface Props {
    title: string;
    description: string;
    tone?: 'warning' | 'info';
    confirmLabel: string;
    confirmVariant?: 'primary' | 'danger';
    cancelLabel?: string;
    cancelVariant?: 'secondary' | 'danger-outline';
    busy?: boolean;
    onConfirm: () => void | Promise<void>;
    onCancel: () => void | Promise<void>;
    onClose?: () => void;
  }

  let {
    title,
    description,
    tone = 'info',
    confirmLabel,
    confirmVariant = 'primary',
    cancelLabel = 'Batal',
    cancelVariant = 'secondary',
    busy = false,
    onConfirm,
    onCancel,
    onClose,
  }: Props = $props();

  let cancelBtnEl = $state<HTMLButtonElement | null>(null);
  let confirmBtnEl = $state<HTMLButtonElement | null>(null);

  onMount(() => {
    // For destructive warnings, default focus to Cancel so accidental Enter won't lose data
    const target = confirmVariant === 'danger' ? cancelBtnEl : confirmBtnEl;
    target?.focus();
  });

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !busy) {
      e.preventDefault();
      if (onClose) onClose();
      else void onCancel();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur-xs"
  role="presentation"
>
  <div
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="confirm-action-title"
    aria-describedby="confirm-action-desc"
    class="paper-card max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl p-5 sm:p-6"
  >
    <div class="flex min-w-0 items-start justify-between gap-3">
      <div class="flex min-w-0 items-start gap-3">
        <div
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={tone === 'warning'
            ? 'background: var(--accent-amber-soft); color: var(--accent-amber);'
            : 'background: var(--accent-sage-soft); color: var(--accent-sage);'}
        >
          {#if tone === 'warning'}
            <AlertTriangle class="h-5 w-5" />
          {:else}
            <CloudUpload class="h-5 w-5" />
          {/if}
        </div>
        <div class="min-w-0 flex-1">
          <h2
            id="confirm-action-title"
            class="font-serif-editorial text-xl font-medium leading-snug [overflow-wrap:anywhere]"
            style="color: var(--ink-primary);"
          >
            {title}
          </h2>
          <p
            id="confirm-action-desc"
            class="mt-1.5 text-sm leading-relaxed [overflow-wrap:anywhere]"
            style="color: var(--ink-secondary);"
          >
            {description}
          </p>
        </div>
      </div>

      {#if onClose}
        <button
          type="button"
          onclick={onClose}
          disabled={busy}
          class="focus-ring shrink-0 rounded-lg p-1 cursor-pointer disabled:opacity-50"
          style="color: var(--ink-muted);"
          aria-label="Tutup"
        >
          <X class="h-4 w-4" />
        </button>
      {/if}
    </div>

    <div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button
        bind:this={cancelBtnEl}
        type="button"
        onclick={() => void onCancel()}
        disabled={busy}
        class="focus-ring rounded-xl border px-4 py-2 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
        style={cancelVariant === 'danger-outline'
          ? 'border-color: var(--accent-terracotta); background: transparent; color: var(--accent-terracotta);'
          : 'border-color: var(--border-hairline); background: var(--bg-surface); color: var(--ink-secondary);'}
      >
        {cancelLabel}
      </button>

      <button
        bind:this={confirmBtnEl}
        type="button"
        onclick={() => void onConfirm()}
        disabled={busy}
        aria-busy={busy}
        aria-label={confirmLabel}
        class="focus-ring relative inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-medium transition-opacity cursor-pointer disabled:opacity-70"
        style={confirmVariant === 'danger'
          ? 'background: var(--accent-terracotta); color: var(--bg-surface);'
          : 'background: var(--ink-primary); color: var(--bg-surface);'}
      >
        <span class={busy ? 'invisible' : ''}>{confirmLabel}</span>
        {#if busy}
          <span class="absolute inset-0 flex items-center justify-center">
            <Spinner class="h-4 w-4" />
          </span>
        {/if}
      </button>
    </div>
  </div>
</div>

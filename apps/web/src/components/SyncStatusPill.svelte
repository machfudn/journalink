<script lang="ts">
  import { Cloud, CloudOff, RefreshCw, AlertCircle, Check } from 'lucide-svelte';
  import type { SyncStatus } from '../lib/sync/engine.js';

  interface Props {
    status: SyncStatus;
    pendingCount: number;
    isAuthenticated: boolean;
    errorMessage?: string;
    onSync: () => void;
    onAuthClick: () => void;
  }

  let { status, pendingCount, isAuthenticated, errorMessage, onSync, onAuthClick }: Props = $props();

  const statusLabel = $derived(
    !isAuthenticated
      ? 'Lokal · Masuk untuk Sinkron'
      : status === 'syncing'
        ? 'Menyinkronkan…'
        : status === 'offline'
          ? `Offline${pendingCount > 0 ? ` · ${pendingCount} antre` : ''}`
          : status === 'error'
            ? errorMessage || 'Gagal sync · Coba lagi'
            : pendingCount > 0
              ? `${pendingCount} menunggu`
              : 'Tersinkron',
  );
</script>

{#if !isAuthenticated}
  <button
    type="button"
    onclick={onAuthClick}
    title={statusLabel}
    aria-label={statusLabel}
    class="focus-ring inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
    style="border-color: var(--border-hairline); background: var(--bg-subtle); color: var(--ink-secondary);"
  >
    <CloudOff class="h-3.5 w-3.5 shrink-0" style="color: var(--accent-terracotta);" />
    <span class="hidden sm:inline">Lokal · Masuk untuk Sinkron</span>
  </button>
{:else}
  <button
    type="button"
    onclick={onSync}
    title={statusLabel}
    aria-label={statusLabel}
    aria-live="polite"
    class="focus-ring inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
    style={status === 'error'
      ? 'border-color: var(--accent-terracotta); background: var(--accent-terracotta-soft); color: var(--accent-terracotta);'
      : status === 'offline'
        ? 'border-color: var(--accent-amber); background: var(--accent-amber-soft); color: var(--accent-amber);'
        : status === 'syncing'
          ? 'border-color: var(--border-hairline); background: var(--bg-subtle); color: var(--ink-secondary);'
          : 'border-color: var(--border-hairline); background: var(--accent-sage-soft); color: var(--accent-sage);'}
  >
    {#if status === 'syncing'}
      <RefreshCw class="h-3.5 w-3.5 shrink-0 animate-spin" />
      <span class="hidden sm:inline">Menyinkronkan…</span>
    {:else if status === 'offline'}
      <CloudOff class="h-3.5 w-3.5 shrink-0" />
      <span class="hidden sm:inline">Offline{pendingCount > 0 ? ` · ${pendingCount} antre` : ''}</span>
    {:else if status === 'error'}
      <AlertCircle class="h-3.5 w-3.5 shrink-0" />
      <span class="hidden sm:inline">Gagal sync · Coba lagi</span>
    {:else if pendingCount > 0}
      <Cloud class="h-3.5 w-3.5 shrink-0" />
      <span class="hidden sm:inline">{pendingCount} menunggu</span>
    {:else}
      <Check class="h-3.5 w-3.5 shrink-0" />
      <span class="hidden sm:inline">Tersinkron</span>
    {/if}
  </button>
{/if}

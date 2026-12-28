<script lang="ts">
  import type { ConflictSnapshot } from '@journalink/shared';
  import { AlertTriangle, RotateCcw, X } from 'lucide-svelte';
  import { formatDateTime, formatDisplayDate } from '../lib/date.js';
  import { hasMarkdownSyntax } from '../lib/markdown.js';

  interface Props {
    conflicts: ConflictSnapshot[];
    onRestore: (snapshot: ConflictSnapshot) => Promise<void>;
    onDismiss: (snapshot: ConflictSnapshot) => Promise<void>;
    onClose: () => void;
  }

  let { conflicts, onRestore, onDismiss, onClose }: Props = $props();
</script>

<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
  <div class="paper-card max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-2xl p-5">
    <div class="mb-4 flex items-center justify-between">
      <h2 class="flex items-center gap-2 font-serif-editorial text-xl font-medium" style="color: var(--ink-primary);">
        <AlertTriangle class="h-5 w-5" style="color: var(--accent-amber);" />
        <span>Versi Konflik Tersimpan ({conflicts.length})</span>
      </h2>
      <button type="button" onclick={onClose} class="p-1 cursor-pointer" style="color: var(--ink-muted);" aria-label="Tutup">
        <X class="h-5 w-5" />
      </button>
    </div>

    <p class="mb-4 text-xs leading-relaxed" style="color: var(--ink-secondary);">
      Saat catatan di tanggal yang sama diedit dari dua perangkat ketika offline, versi yang kalah tetap kami simpan di sini agar tidak ada tulisan yang hilang.
    </p>

    <div class="space-y-3">
      {#each conflicts as cf (cf.id)}
        <div class="rounded-xl border p-3.5" style="border-color: var(--border-hairline); background: var(--bg-subtle);">
          <div class="mb-2 flex items-center justify-between gap-2 text-xs" style="color: var(--ink-muted);">
            <div class="flex items-center gap-2">
              <span class="tabular-nums font-medium">{formatDisplayDate(cf.localDate)}</span>
              {#if hasMarkdownSyntax(cf.losingBody)}
                <span
                  class="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                  style="background: var(--bg-surface); border: 1px solid var(--border-hairline); color: var(--ink-secondary);"
                >
                  Markdown
                </span>
              {/if}
            </div>
            <span>Disimpan {formatDateTime(cf.createdAt)}</span>
          </div>
          {#if cf.losingTitle}
            <p class="font-serif-editorial text-base font-medium" style="color: var(--ink-primary);">{cf.losingTitle}</p>
          {/if}
          <p class="mt-1 whitespace-pre-wrap text-xs leading-relaxed" style="color: var(--ink-secondary);">
            {cf.losingBody || '(kosong)'}
          </p>
          <div class="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onclick={() => onDismiss(cf)}
              class="rounded-lg px-3 py-1.5 text-xs cursor-pointer"
              style="color: var(--ink-muted);"
            >
              Abaikan
            </button>
            <button
              type="button"
              onclick={() => onRestore(cf)}
              class="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
              style="background: var(--accent-amber); color: #fff;"
            >
              <RotateCcw class="h-3.5 w-3.5" />
              <span>Pulihkan Versi Ini</span>
            </button>
          </div>
        </div>
      {/each}
    </div>
  </div>
</div>

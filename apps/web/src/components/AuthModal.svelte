<script lang="ts">
  import { Eye, EyeOff, X } from 'lucide-svelte';
  import Spinner from './Spinner.svelte';

  interface Props {
    onLogin: (email: string, password: string) => Promise<void>;
    onRegister: (email: string, password: string, displayName: string) => Promise<void>;
    onClose: () => void;
  }

  let { onLogin, onRegister, onClose }: Props = $props();

  let mode = $state<'login' | 'register'>('login');
  let email = $state('');
  let password = $state('');
  let displayName = $state('');
  let showPassword = $state(false);
  let loading = $state(false);
  let error = $state('');
  let pointerDownOnBackdrop = false;

  function switchMode(nextMode: 'login' | 'register') {
    mode = nextMode;
    error = '';
    showPassword = false;
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    loading = true;
    try {
      if (mode === 'login') {
        await onLogin(email, password);
      } else {
        await onRegister(email, password, displayName);
      }
      onClose();
    } catch (err) {
      error = err instanceof Error ? err.message : 'Terjadi kesalahan';
    } finally {
      loading = false;
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (!loading) onClose();
  }

  function handleBackdropPointerDown(e: PointerEvent) {
    pointerDownOnBackdrop = e.target === e.currentTarget;
  }

  function handleBackdropClick(e: MouseEvent) {
    const shouldClose = pointerDownOnBackdrop && e.target === e.currentTarget && !loading;
    pointerDownOnBackdrop = false;
    if (shouldClose) onClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  role="presentation"
  onpointerdown={handleBackdropPointerDown}
  onclick={handleBackdropClick}
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
>
  <div
    role="dialog"
    aria-modal="true"
    aria-labelledby="auth-modal-title"
    class="paper-card w-full max-w-md rounded-2xl p-6"
  >
    <div class="mb-5 flex items-center justify-between">
      <div>
        <h2 id="auth-modal-title" class="font-serif-editorial text-2xl font-medium" style="color: var(--ink-primary);">
          {mode === 'login' ? 'Masuk ke Journalink' : 'Buat Akun Journalink'}
        </h2>
        <p class="mt-0.5 text-xs" style="color: var(--ink-muted);">
          Sinkronkan catatan harian offline-first antara Web & Android.
        </p>
      </div>
      <button
        type="button"
        onclick={onClose}
        disabled={loading}
        class="p-1 cursor-pointer disabled:opacity-50"
        style="color: var(--ink-muted);"
        aria-label="Tutup"
      >
        <X class="h-5 w-5" />
      </button>
    </div>

    <form onsubmit={handleSubmit} class="space-y-3.5">
      {#if mode === 'register'}
        <div>
          <label for="displayName" class="mb-1 block text-xs font-medium" style="color: var(--ink-secondary);">Nama</label>
          <input
            id="displayName"
            type="text"
            bind:value={displayName}
            required
            class="w-full rounded-xl border px-3 py-2 text-sm outline-none"
            style="border-color: var(--border-hairline); background: var(--bg-canvas); color: var(--ink-primary);"
          />
        </div>
      {/if}
      <div>
        <label for="email" class="mb-1 block text-xs font-medium" style="color: var(--ink-secondary);">Email</label>
        <input
          id="email"
          type="email"
          bind:value={email}
          required
          autocomplete="email"
          class="w-full rounded-xl border px-3 py-2 text-sm outline-none"
          style="border-color: var(--border-hairline); background: var(--bg-canvas); color: var(--ink-primary);"
        />
      </div>
      <div>
        <label for="password" class="mb-1 block text-xs font-medium" style="color: var(--ink-secondary);">Password</label>
        <div class="relative">
          <input
            id="password"
            type={showPassword ? 'text' : 'password'}
            bind:value={password}
            required
            minlength={mode === 'register' ? 8 : 1}
            autocomplete={mode === 'login' ? 'current-password' : 'new-password'}
            class="w-full rounded-xl border py-2 pl-3 pr-10 text-sm outline-none"
            style="border-color: var(--border-hairline); background: var(--bg-canvas); color: var(--ink-primary);"
          />
          <button
            type="button"
            onclick={() => (showPassword = !showPassword)}
            class="absolute inset-y-0 right-0 flex items-center px-3 cursor-pointer"
            style="color: var(--ink-muted);"
            aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
            aria-pressed={showPassword}
          >
            {#if showPassword}
              <EyeOff class="h-4 w-4" />
            {:else}
              <Eye class="h-4 w-4" />
            {/if}
          </button>
        </div>
      </div>

      {#if error}
        <p class="rounded-lg px-3 py-2 text-xs" style="background: var(--accent-terracotta-soft); color: var(--accent-terracotta);">
          {error}
        </p>
      {/if}

      <button
        type="submit"
        disabled={loading}
        aria-busy={loading}
        aria-label={mode === 'login' ? 'Masuk' : 'Daftar'}
        class="relative inline-flex w-full items-center justify-center rounded-xl py-2.5 text-sm font-medium transition-opacity cursor-pointer disabled:opacity-70"
        style="background: var(--ink-primary); color: var(--bg-surface);"
      >
        <span class={loading ? 'invisible' : ''}>{mode === 'login' ? 'Masuk' : 'Daftar'}</span>
        {#if loading}
          <span class="absolute inset-0 flex items-center justify-center">
            <Spinner class="h-4 w-4" />
          </span>
        {/if}
      </button>
    </form>

    <div class="mt-4 text-center text-xs" style="color: var(--ink-muted);">
      {#if mode === 'login'}
        Belum punya akun?
        <button type="button" onclick={() => switchMode('register')} class="font-medium underline cursor-pointer" style="color: var(--ink-primary);">
          Daftar
        </button>
      {:else}
        Sudah punya akun?
        <button type="button" onclick={() => switchMode('login')} class="font-medium underline cursor-pointer" style="color: var(--ink-primary);">
          Masuk
        </button>
      {/if}
    </div>
  </div>
</div>

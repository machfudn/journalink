<script lang="ts">
  import { Loader2 } from 'lucide-svelte';

  interface Props {
    class?: string;
  }

  let { class: className = 'h-4 w-4' }: Props = $props();
</script>

<Loader2 class={`${className} shrink-0 animate-spin`} aria-hidden="true" />

import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tailwindcss(), svelte()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (
            id.includes('@tiptap') ||
            id.includes('prosemirror') ||
            id.includes('tiptap-markdown') ||
            id.includes('markdown-it') ||
            id.includes('linkifyjs') ||
            id.includes('entities')
          ) {
            return 'vendor-editor';
          }
          if (id.includes('@capacitor') || id.includes('jeep-sqlite') || id.includes('sql.js')) {
            return 'vendor-capacitor';
          }
          if (id.includes('lucide-svelte')) {
            return 'vendor-icons';
          }
          if (id.includes('svelte')) {
            return 'vendor-svelte';
          }
        },
      },
    },
  },
});

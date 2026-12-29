import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tailwindcss(), svelte()],
  server: {
    host: '127.0.0.1',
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
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/markdown-it/') ||
            normalized.includes('/node_modules/linkify-it/') ||
            normalized.includes('/node_modules/entities/') ||
            normalized.includes('/node_modules/uc.micro/') ||
            normalized.includes('/node_modules/mdurl/') ||
            normalized.includes('/node_modules/punycode.js/')
          ) {
            return 'vendor-markdown';
          }
          if (
            normalized.includes('/node_modules/@tiptap/') ||
            normalized.includes('/node_modules/prosemirror-') ||
            normalized.includes('/node_modules/tiptap-markdown/') ||
            normalized.includes('/node_modules/linkifyjs/')
          ) {
            return 'vendor-editor';
          }
          if (
            normalized.includes('/node_modules/@capacitor/core/') ||
            normalized.includes('/node_modules/@capacitor/app/') ||
            normalized.includes('/node_modules/@capacitor/network/')
          ) {
            return 'vendor-capacitor';
          }
          if (normalized.includes('/node_modules/svelte/')) {
            return 'vendor-svelte';
          }
        },
      },
    },
  },
});

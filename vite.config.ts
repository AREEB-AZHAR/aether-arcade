import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 4096,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        runeslinger: resolve(__dirname, 'runeslinger.html'),
        'aether-clock': resolve(__dirname, 'aether-clock.html'),
        'chrono-siege': resolve(__dirname, 'chrono-siege.html'),
      },
    },
  },
});

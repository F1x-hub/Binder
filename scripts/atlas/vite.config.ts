import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Сборка scripts/atlas/build.ts в один файл для Node: пути «@/…» из src/lib разрешает Vite.
export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  resolve: {
    alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) },
  },
  logLevel: 'warn',
  publicDir: false,
  build: {
    ssr: 'scripts/atlas/build.ts',
    outDir: '.output/atlas',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rollupOptions: { output: { entryFileNames: '[name].mjs' } },
  },
});

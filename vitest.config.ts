import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    // Часть тестов загружает модули заново или перебирает целый список карт: в три прогона сразу и на слабой машине это до полуминуты
    testTimeout: 60_000,
  },
});

import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@formforge/schema': fileURLToPath(new URL('./packages/schema/src/index.ts', import.meta.url)),
      '@formforge/renderer': fileURLToPath(new URL('./packages/renderer/src/index.ts', import.meta.url)),
    },
  },
  test: { include: ['packages/*/test/**/*.test.{ts,tsx}', 'apps/*/test/**/*.test.{ts,tsx}'] },
});

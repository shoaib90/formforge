import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@formforge/schema': fileURLToPath(new URL('../../packages/schema/src/index.ts', import.meta.url)),
      '@formforge/renderer': fileURLToPath(new URL('../../packages/renderer/src/index.ts', import.meta.url)),
    },
    dedupe: ['react', 'react-dom'],
  },
});

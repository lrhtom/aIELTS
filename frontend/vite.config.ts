import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';

/**
 * Vite build and test configuration
 * Configures the pure client-side SPA build and the Vitest test suite.
 */
export default defineConfig({
  worker: { format: 'es' },
  plugins: [tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    // No external runtime dependencies; the output is fully self-contained
    assetsInlineLimit: 4096,
  },
  test: {
    setupFiles: ['src/tests/catalogs-setup.ts'],
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});

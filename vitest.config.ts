import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: true,
  },
  resolve: {
    alias: {
      '@shared': '/src/shared',
      '@client': '/src/client',
      '@worker': '/src/worker',
    },
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Unit tests only: no database. Integration tests (*.int.test.ts) arrive in T14.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    exclude: ['**/*.int.test.ts', '**/node_modules/**', 'src/generated/**'],
  },
});

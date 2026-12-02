import { defineConfig } from 'vitest/config';

// Integration tests only (need a database): `pnpm --filter @hessabi/db run test:int`.
// The whole suite skips itself when the TEST_* URLs are missing.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.int.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});

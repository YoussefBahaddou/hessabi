// Re-exports the shared Next.js preset. `tsconfigRootDir` is required by the
// type-aware `projectService` (see packages/config/eslint/base.mjs).
import next from '@hessabi/config/eslint/next';
import { defineConfig } from 'eslint/config';

export default defineConfig([
  next,
  {
    languageOptions: {
      parserOptions: {
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // packages/ui has no pages or app directory; the rule only applies to apps.
    rules: {
      '@next/next/no-html-link-for-pages': 'off',
    },
  },
]);

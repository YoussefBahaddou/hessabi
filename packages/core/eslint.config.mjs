// Re-exports the shared library preset. `tsconfigRootDir` is required by the
// type-aware `projectService` (see packages/config/eslint/base.mjs).
import library from '@hessabi/config/eslint/library';
import { defineConfig } from 'eslint/config';

export default defineConfig([
  library,
  {
    languageOptions: {
      parserOptions: {
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
]);

// Re-exports the shared library preset. `tsconfigRootDir` is required by the
// type-aware `projectService` (see packages/config/eslint/base.mjs).
// The generated client (src/generated/**) is ignored by the shared base preset.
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

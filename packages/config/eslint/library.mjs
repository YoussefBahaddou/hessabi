// ESLint 9 flat config for pure TypeScript library packages (core, ...).
// Only the ECMAScript built-ins are declared as globals: no Node.js and no
// browser globals. Packages that need them add their own `globals` entry.
import prettier from 'eslint-config-prettier';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

import base from './base.mjs';

export default defineConfig([
  base,
  {
    languageOptions: {
      globals: { ...globals.builtin },
    },
  },
  // Must stay last.
  prettier,
]);

// ESLint 9 flat config for the Next.js application (App Router).
// `eslint-config-next` 16 ships flat configs; they import the `next` package,
// so a consumer must have `next` installed.
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';
import { defineConfig } from 'eslint/config';

import base from './base.mjs';

export default defineConfig([
  base,
  nextVitals,
  nextTypescript,
  // Must stay last: base already ends with it, but the Next.js configs come after.
  prettier,
]);

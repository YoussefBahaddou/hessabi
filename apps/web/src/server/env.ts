import 'server-only';

import { z } from 'zod';

/**
 * Server environment, validated lazily (context section 6, rule 8).
 *
 * Nothing here reads `process.env` at import time, so `next build` works with no
 * secret. The first call to `getServerEnv()` parses and memoizes the result.
 * Every variable is documented in `docs/environment.md`; `pnpm check:env` enforces it.
 */
const serverEnvSchema = z.object({
  // Runtime connection as `hessabi_app` through Neon's pooled URL (ADR-0004).
  DATABASE_URL: z.url({ protocol: /^postgresql$/ }),
  // Set from GITHUB_SHA at build time in CI; `local` on a developer machine.
  APP_COMMIT_SHA: z.string().min(1).default('local'),
  // Injected by Vercel at runtime (for example `fra1`).
  VERCEL_REGION: z.string().min(1).optional(),
  // E-mail proof of concept (ADR-0007). All optional: absent means the route is off. Deliberately
  // plain strings, so a typo here can never make `getServerEnv()` fail and take /api/health down
  // with it; the route checks and treats an empty value as unset.
  GMAIL_SMTP_USER: z.string().optional(),
  GMAIL_SMTP_APP_PASSWORD: z.string().optional(),
  EMAIL_POC_ENABLED: z.string().optional(),
  EMAIL_POC_SECRET: z.string().optional(),
  EMAIL_POC_RECIPIENT: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

type EnvSource = Readonly<Record<string, string | undefined>>;

/** Thrown when the environment is invalid. The message names variables, never values. */
export class EnvError extends Error {
  readonly missing: readonly string[];
  readonly invalid: readonly string[];

  constructor(missing: readonly string[], invalid: readonly string[]) {
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing: ${missing.join(', ')}`);
    if (invalid.length > 0) parts.push(`invalid: ${invalid.join(', ')}`);
    super(`Invalid server environment (${parts.join('; ')}). See docs/environment.md.`);
    this.name = 'EnvError';
    this.missing = missing;
    this.invalid = invalid;
  }
}

/**
 * Parses a source (normally `process.env`). Only the variable names of failed
 * checks are reported: Zod's own messages are dropped because they can echo input.
 */
export function parseServerEnv(source: EnvSource): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (result.success) return result.data;

  const missing = new Set<string>();
  const invalid = new Set<string>();
  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? '(unknown)');
    if (source[name] === undefined) missing.add(name);
    else invalid.add(name);
  }
  throw new EnvError([...missing], [...invalid]);
}

let cached: ServerEnv | undefined;

/** Validated server environment. Parses on the first call only; a failure is not cached. */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

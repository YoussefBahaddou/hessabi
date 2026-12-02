import 'server-only';

import { getPrisma, type PrismaClient } from '@hessabi/db';

/**
 * Runtime database client, connected as the least-privilege role `hessabi_app`
 * through Neon's pooled URL (ADR-0004). Nothing connects until the first query.
 * T15 replaces `process.env` with the validated environment module.
 */
export function db(): PrismaClient {
  return getPrisma(process.env.DATABASE_URL ?? '');
}

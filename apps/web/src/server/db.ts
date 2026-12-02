import 'server-only';

import { getPrisma, type PrismaClient } from '@hessabi/db';

import { getServerEnv } from './env';

/**
 * Runtime database client, connected as the least-privilege role `hessabi_app`
 * through Neon's pooled URL (ADR-0004). Nothing connects until the first query,
 * and the environment is validated on the first call, never at import time.
 */
export function db(): PrismaClient {
  return getPrisma(getServerEnv().DATABASE_URL);
}

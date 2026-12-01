// Prisma client factory (driver decision: ADR-0004).
//
// One driver everywhere: `@prisma/adapter-pg` (node-postgres over TCP). Production uses
// Neon's POOLED URL for the least-privilege role `hessabi_app`; CI uses a vanilla
// PostgreSQL 18 container. The same code path therefore runs in tests and production.
//
// No `import 'server-only'` here: this package also runs under plain Node and Vitest.
// `apps/web` adds that guard in the module that calls `getPrisma()` (T14).
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from './generated/prisma/client.ts';

/**
 * Creates a new Prisma client that talks to PostgreSQL through node-postgres.
 * Nothing connects until the first query. The connection string is never logged.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  if (connectionString.trim() === '') {
    // Generic message on purpose: never echo the (possibly secret) value.
    throw new Error('createPrismaClient: the connection string is empty.');
  }
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

type PrismaCache = { __hessabiPrisma?: Map<string, PrismaClient> };

/**
 * Returns one client per connection string, cached on `globalThis` so that Next.js
 * hot reloads in development do not open a new pool on every change.
 */
export function getPrisma(connectionString: string): PrismaClient {
  const cache = globalThis as typeof globalThis & PrismaCache;
  cache.__hessabiPrisma ??= new Map();
  const existing = cache.__hessabiPrisma.get(connectionString);
  if (existing !== undefined) {
    return existing;
  }
  const client = createPrismaClient(connectionString);
  cache.__hessabiPrisma.set(connectionString, client);
  return client;
}

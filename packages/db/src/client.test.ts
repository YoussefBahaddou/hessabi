import { afterAll, describe, expect, it } from 'vitest';

import { createPrismaClient, getPrisma } from './client.ts';

// Nothing here connects: Prisma and node-postgres only connect on the first query.
// Port 1 on localhost is a fake, non-secret target.
const URL_A = 'postgresql://user:not-a-secret@127.0.0.1:1/a';
const URL_B = 'postgresql://user:not-a-secret@127.0.0.1:1/b';

describe('createPrismaClient', () => {
  it('rejects an empty connection string without echoing it', () => {
    expect(() => createPrismaClient('  ')).toThrow('the connection string is empty');
  });

  it('builds a client with the pg driver adapter, without connecting', async () => {
    const client = createPrismaClient(URL_A);
    expect(typeof client.appMeta.findUnique).toBe('function');
    await client.$disconnect();
  });
});

describe('getPrisma', () => {
  afterAll(async () => {
    await getPrisma(URL_A).$disconnect();
    await getPrisma(URL_B).$disconnect();
  });

  it('returns one cached client per connection string', () => {
    expect(getPrisma(URL_A)).toBe(getPrisma(URL_A));
    expect(getPrisma(URL_A)).not.toBe(getPrisma(URL_B));
  });
});

// Prisma CLI configuration (Prisma 7.10 file name; see ADR-0004).
//
// Only the CLI reads this file (`generate`, `validate`, `migrate *`). The runtime never
// does: it receives its connection string through `createPrismaClient()`.
//
// `MIGRATOR_DATABASE_URL` is the DIRECT (unpooled) URL of the owner role
// `hessabi_migrator`. Locally it comes from the git-ignored `packages/db/.env`
// (through dotenv); in CI it comes from the GitHub environment secrets.
// `generate`, `validate` and `migrate diff --from-empty` need no database, so the URL
// may be absent: commands that do connect (`migrate deploy`, `migrate status`) fail
// with a clear Prisma error instead.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['MIGRATOR_DATABASE_URL'],
  },
});

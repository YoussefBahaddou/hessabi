# ADR-0004: Database: Neon branches, roles, Prisma 7, migrations and driver adapter

- Status: Accepted
- Date: 2026-12-01

## Context

- **Product constraints.** Hessabi's history must become append-only and tamper-evident (spec §11.3 and §11.5: a hash-chained event log protected by triggers, privileges and row-level security from Lot 2). That is only possible if the application never connects as a role that owns the tables, is a superuser, or has `BYPASSRLS`. Every schema change must also be versioned and applied the same way everywhere.
- **Platform facts** (checked 2026-11-25 and 2026-12-01):
  - The database is PostgreSQL 18 on Neon Free, project `hessabi`, AWS eu-central-1 (Frankfurt), next to Vercel `fra1` ([ADR-0002](0002-typescript-stack-on-vercel-and-neon.md)).
  - On Neon, roles created in the console, API or CLI join `neon_superuser`, which has `BYPASSRLS` and `CREATEROLE`. A child branch copies its parent's roles **with their passwords** (audit F-09).
  - Neon gives each branch a direct endpoint and a pooled (PgBouncer, transaction mode) endpoint. Session-level state, including session advisory locks, does not survive transaction pooling. Prisma Migrate takes a session advisory lock, so it needs the direct endpoint.
  - `prisma@latest` is an 8.0 release candidate, while `@prisma/client@latest` is 7.10.1. Better Auth (Lot 1) does not support Prisma 8 (audit F-04, [ADR-0003](0003-monorepo-and-toolchain.md)).
  - Prisma 7 removes `url` and `directUrl` from `schema.prisma`. The CLI reads its URL from a TypeScript config file; Prisma 7.10's `init` names it `prisma7.config.ts`. The runtime client always needs a **driver adapter**.
  - Measured in T12 with Prisma 7.10.1: `prisma validate`, `prisma generate` and `prisma migrate diff --from-empty` work with **no** datasource URL. `migrate deploy` and `migrate status` without a URL fail with "The datasource.url property is required in your Prisma config file".
  - The Neon serverless driver (`@neondatabase/serverless`, behind `@prisma/adapter-neon`) speaks to Neon's proxy over WebSocket or HTTP. It cannot connect to the vanilla PostgreSQL 18 container used by CI integration tests (audit F-53, F-24).
  - Neon enables `pg_stat_statements`, which keeps the text of utility statements such as `ALTER ROLE … PASSWORD '…'`.

## Decision

### Branches and roles

- **Branches:** `main` (production), `preview` (shared by every pull-request preview; test data only) and `dev` (the developer laptop). Each branch has its **own** passwords: child branches get their passwords reset after creation.
- **`hessabi_migrator`** is the owner role (created in the Neon console, so a member of `neon_superuser`). It owns database `hessabi` and every schema object. It is used only by CI (GitHub environments `preview` and `production`) and on the laptop against `dev`. The laptop never holds `main` credentials.
- **`hessabi_app`** is the runtime role. It is created **with SQL, never in the console**, by `packages/db/scripts/bootstrap-app-role.ts`, run as `hessabi_migrator` once per branch:
  - inputs from environment variables only (`MIGRATOR_DATABASE_URL`, `APP_ROLE_PASSWORD`), never arguments;
  - password rule: at least 32 lowercase hex characters (T13 generates 64, i.e. 256 bits);
  - refuses to run unless `current_database()` is `hessabi`;
  - in one transaction: `CREATE ROLE hessabi_app WITH LOGIN` if missing, `ALTER ROLE … PASSWORD`, `REVOKE ALL ON DATABASE hessabi FROM PUBLIC`, `GRANT CONNECT ON DATABASE hessabi TO hessabi_app`;
  - the password is sent as a **SCRAM-SHA-256 verifier computed by the script** (4096 iterations, random 16-byte salt, wrapped in `escapeLiteral`), as `psql \password` does. The plaintext never reaches the server, its logs or `pg_stat_statements`;
  - **fail-closed check** before `COMMIT`: if the role cannot log in, or has `SUPERUSER`, `BYPASSRLS`, `CREATEROLE`, `CREATEDB` or `REPLICATION`, or is a member of any role (including `neon_superuser`), everything is rolled back;
  - prints only `rolname`, `rolcanlogin`, `rolsuper`, `rolbypassrls`, the `neon_superuser` membership and the role's memberships. It never prints a URL or a password; errors print message and code only, never the error object;
  - idempotent: a second run only resets the password and re-applies the grants.

### Prisma

- **Prisma 7.10.1 exactly** for `prisma`, `@prisma/client` and `@prisma/adapter-pg`, with `pg` 8.23.1. Never `prisma@latest`. Re-evaluate Prisma 8 after Lot 2. The CLI's "Update available 7.10.1 -> 8.0.0-rc" banner is ignored.
- **CLI config:** `packages/db/prisma7.config.ts` (the 7.10 name; kept). It loads `dotenv/config`, sets `schema: prisma/schema.prisma` and `migrations.path: prisma/migrations`, and sets `datasource.url` to `process.env.MIGRATOR_DATABASE_URL`, the **direct** URL of `hessabi_migrator`. Locally it comes from the git-ignored `packages/db/.env`; in CI from environment secrets. When it is absent the value is `undefined`: generation and validation still work, so `pnpm install && pnpm build` and `pnpm verify` need no secret, and no placeholder URL exists.
- **Schema:** generator `prisma-client`, output `packages/db/src/generated/prisma` (git-ignored, regenerated by the package's `build` script, which turbo runs before `lint`, `typecheck` and `test`); datasource `postgresql` with no `url`.
- **`app_meta`** (`AppMeta`: `key` text primary key, `value` text, `updated_at` `timestamptz(3)` default now) is the only table in Step 1. It is technical metadata, never business data or secrets. Business tables start in Lot 2. `timestamptz(3)` follows the millisecond rule for hashed timestamps (audit F-10).

### Driver adapter (audit F-53)

- **We use `@prisma/adapter-pg` (node-postgres over TCP) in every environment.** Production and previews connect as `hessabi_app` through Neon's **pooled** URL; CI integration tests connect to the `postgres:18` service container; local development connects to the `dev` branch's pooled URL. `@prisma/adapter-neon` and `@neondatabase/serverless` are **not** installed.
- `createPrismaClient(connectionString)` in `src/client.ts` builds `new PrismaClient({ adapter: new PrismaPg({ connectionString }) })` and rejects an empty string without echoing it. `getPrisma(connectionString)` caches one client per connection string on `globalThis` (Next.js dev hot reload). The package does **not** import `server-only`, because it also runs under plain Node and Vitest; `apps/web` adds that guard where it calls `getPrisma()` (T14).
- Runtime code that needs a lock uses **transaction-scoped** advisory locks (`pg_advisory_xact_lock`) inside an interactive transaction, never session locks: those do not survive the transaction pooler.

### Migrations

- **Only `prisma migrate deploy`, run by CI as `hessabi_migrator` over the direct URL,** changes `preview` and `main`. `migrate dev` and `db push` are never used against Neon.
- **Never edit a migration once it is applied anywhere** (Prisma checksums each `migration.sql`; files are LF via `.gitattributes`). Fixes are new migrations. Changes follow **expand → migrate data → contract**, so the running deployment keeps working while a migration runs.
- **Generation:** each migration's SQL is generated offline with `prisma migrate diff --from-… --to-schema prisma/schema.prisma --script`, then hand-written SQL (grants, later triggers and RLS) is appended below a marked line.
- **`0001_baseline`:** `CREATE TABLE "app_meta"` (generated), then appended:
  - `REVOKE CREATE ON SCHEMA public FROM PUBLIC` (already the default since PostgreSQL 15; stated so it never depends on a template);
  - `GRANT USAGE ON SCHEMA public TO hessabi_app` and `GRANT SELECT ON TABLE app_meta TO hessabi_app`;
  - `ALTER DEFAULT PRIVILEGES FOR ROLE hessabi_migrator IN SCHEMA public` granting `SELECT, INSERT, UPDATE, DELETE` on future tables and `USAGE, SELECT` on future sequences to `hessabi_app`;
  - the seed row `('schema_baseline', '0001')`.
- **Order on a new branch:** bootstrap `hessabi_app` first, then `migrate deploy` (the grants name the role).
- **CI parity (audit F-24):** `packages/db/sql/ci-bootstrap.sql`, run as the container's superuser, creates `hessabi_migrator` (`NOSUPERUSER CREATEDB CREATEROLE`, throwaway password `ci-migrator`) and database `hessabi`. CI then runs the **same** bootstrap script as the migrator, then `migrate deploy`, so CI exercises the production role model and the script on every run.

### Supply chain (`allowBuilds`)

- `prisma: false`: its `preinstall` only checks the Node.js version, which `engines` already enforces.
- `@prisma/engines: false`: its `postinstall` pre-downloads the native schema engine. Measured in T12: with the script denied, the CLI downloads the engine on its first command (`binaries.prisma.sh`, checksum-verified by Prisma), and every command needed here works. Denying keeps `pnpm install` free of network side effects from dependency scripts.

## Consequences

### Positive

- The runtime can never own, alter or create tables, and cannot bypass RLS: the role model Lot 2 needs for the append-only event log already exists.
- One driver in tests and production: transactions, isolation levels, advisory locks and (later) trigger errors behave the same in CI and on Neon.
- Builds, lint, typecheck and unit tests need no database and no secret.
- Rehearsed in T12 on a throwaway local PostgreSQL 18.0 cluster, with no real credential: `ci-bootstrap.sql` → bootstrap script (twice: "Created", then "Updated") → `migrate deploy` ("All migrations have been successfully applied") → `migrate status` ("Database schema is up to date!"). As `hessabi_app`: `SELECT` on `app_meta` works; `CREATE TABLE` gives "permission denied for schema public"; `INSERT` into `app_meta` and reading `_prisma_migrations` are denied; a wrong password is refused; the stored password is a 4096-iteration SCRAM verifier. Through `createPrismaClient` as `hessabi_app`: read, interactive transaction with `pg_advisory_xact_lock`, and a refused write (`P2039`).

### Negative

- **Cold start:** `pg` opens a TCP + TLS connection on a cold function, where the Neon HTTP driver can answer a single query in one round trip. Neon's scale-to-zero adds its own wake-up delay either way. T23 measures the first-request latency against PERF-03 (< 3 s). If `pg` is the bottleneck, a new ADR may switch production to `adapter-neon`, keeping `createPrismaClient()` as the only entry point.
- **Pool size:** each warm function instance keeps a small `pg` pool (node-postgres defaults). Through the PgBouncer endpoint that is acceptable for two users; T14/T23 revisit pool size and idle handling on Vercel.
- **Default privileges include `UPDATE` and `DELETE`** on future tables. Every append-only table (Lot 2) must therefore `REVOKE UPDATE, DELETE` (and `TRUNCATE`) from `hessabi_app` in its own migration, in addition to triggers. A review checklist item for Lot 2.
- The schema engine is downloaded at first CLI use, so CI needs network access to `binaries.prisma.sh` (it already needs the npm registry).
- `hessabi_app` keeps the PostgreSQL default `CONNECT` on other databases of the branch (only `hessabi` revokes `PUBLIC`). It has no privileges there beyond `PUBLIC`'s; revisit if other databases ever hold data.
- `getPrisma()` caches clients by connection string in memory. That is fine for one runtime URL per process; never feed it per-request strings.

## Alternatives considered

- **`@prisma/adapter-neon` in production and `@prisma/adapter-pg` in tests,** behind the same factory: faster single queries on a cold start over HTTP, but CI would never exercise the production driver, exactly where transactions, advisory locks and triggers matter most. WebSocket mode also needs a `ws` polyfill and adds a second driver to maintain. Kept as the fallback if T23 shows `pg` cold starts break PERF-03.
- **`adapter-neon` everywhere:** impossible, since CI's vanilla PostgreSQL has no Neon proxy (F-53).
- **Creating `hessabi_app` in the Neon console:** puts the runtime role in `neon_superuser`, which has `BYPASSRLS` (F-09). Rejected.
- **Runtime connected as the owner:** simplest, but defeats privileges, triggers and RLS. Rejected.
- **Sending the plaintext password in `ALTER ROLE`:** what the first plan described; it would leave the password in `pg_stat_statements` and possibly server logs. The client-computed verifier costs a few lines and is tested against node-postgres' own SCRAM client. Rejected.
- **A fake placeholder `MIGRATOR_DATABASE_URL` for `prisma generate`:** unnecessary, because Prisma 7.10.1 generates without any URL. Rejected, to avoid a URL-shaped string that looks like a credential.
- **Approving the Prisma build scripts:** unnecessary, as measured. Rejected.

## References

- Specification (private): §11.3, §11.5, §12.1, §12.4, §14.1
- Audit (private): F-04, F-09, F-10, F-24, F-53
- Prisma 7.10.1 behaviour: measured locally in T12 (`prisma --version`, `prisma init`, `prisma migrate diff --help`, `validate`, `generate`, `migrate deploy`/`status`), 2026-12-01
- Prisma ORM documentation (Prisma 7 config file, driver adapters): https://www.prisma.io/docs
- Neon documentation (roles and `neon_superuser`, connection pooling): https://neon.com/docs (facts as recorded in the private audit, 2026-11-25)
- PostgreSQL 18 documentation (`CREATE ROLE`, password authentication): https://www.postgresql.org/docs/18/
- SCRAM: RFC 5802 and RFC 7677 (the verifier was also checked against node-postgres 8.23.1's SCRAM client and a real PostgreSQL 18.0 login)

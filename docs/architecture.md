# Architecture

Hessabi is one Next.js application on Vercel, with PostgreSQL on Neon. The business logic lives in a framework-independent package, following a "light hexagonal" design (ports and adapters). The decisions behind this are recorded in [ADR-0002](adr/0002-typescript-stack-on-vercel-and-neon.md) (stack), [ADR-0003](adr/0003-monorepo-and-toolchain.md) (monorepo and toolchain) and [ADR-0004](adr/0004-database-neon-roles-prisma-migrations.md) (database).

## Layers

The code is organised in four layers. Outer layers depend on inner layers, never the reverse. `pnpm depcruise` (dependency-cruiser, run by `pnpm verify` and by CI) enforces this rule.

1. **Domain** (`packages/core/src/domain`): entities, business rules, state machines, balance computation and authorisation policies. No external dependency. Empty until Lot 2, apart from its README.
2. **Application** (`packages/core/src/application`): use cases and ports (interfaces such as `Mailer`). Depends only on the domain. The `Mailer` port exists as types only.
3. **Infrastructure** (`packages/infra`, `packages/db`): adapters that implement the ports. Today: the Gmail SMTP `Mailer` adapter and the Prisma database access with its role bootstrap and migrations.
4. **Presentation** (`apps/web`): React pages, server actions and API routes. It composes the other layers.

`packages/core` imports nothing from Next.js, React, Prisma, the database or Node I/O modules.

## Deployment

Browsers talk only to Vercel over HTTPS. Vercel functions run in region `fra1` (Frankfurt), next to the Neon database in AWS eu-central-1 (Frankfurt). Deployments are built by GitHub Actions and uploaded with the Vercel CLI (prebuilt deployments, see [ADR-0005](adr/0005-ci-cd-github-actions-and-vercel.md)). Vercel never builds from Git.

```mermaid
flowchart LR
  Browser["Browser"] -->|"HTTPS"| Vercel["Vercel, region fra1<br/>Next.js application"]
  Vercel -->|"runtime role hessabi_app, pooled URL"| Neon["Neon PostgreSQL 18<br/>AWS eu-central-1"]
  GHA["GitHub Actions"] -->|"vercel build and deploy --prebuilt"| Vercel
  GHA -->|"migrations as hessabi_migrator, direct URL"| Neon
  GHA -->|"smoke test of /api/health"| Vercel
```

Migrations run before each production deployment, as the owner role `hessabi_migrator`, from GitHub Actions only. The running application connects as the least-privilege role `hessabi_app`.

## What exists after Step 1

- A Next.js 16 application (`apps/web`) with French as the default language, an Arabic right-to-left layout, and a `GET /api/health` endpoint that checks the database.
- Baseline security headers and no `X-Powered-By` header (see [security.md](security.md)).
- Shared packages: `@hessabi/config` (TypeScript and ESLint presets), `@hessabi/core` (skeleton, `assertNever`, the `Mailer` port types), `@hessabi/infra` (Gmail SMTP `Mailer` adapter), `@hessabi/db` (Prisma 7 client, baseline migration `0001`, role bootstrap script), `@hessabi/ui` (Tailwind CSS v4 and a shadcn/ui button).
- A database with two roles, `hessabi_migrator` (owner, used by CI and locally on the `dev` branch) and `hessabi_app` (runtime). The only table is the technical `app_meta`.
- Gmail SMTP was proven to work from a Vercel production function ([ADR-0007](adr/0007-email-mailer-port-and-gmail-smtp.md)). The verification route used for that proof was deleted in Step 2 (T2); the `Mailer` port and the adapter stay.
- Tests: Vitest unit tests in the packages that contain code, a database privilege integration test, and one Playwright end-to-end test.
- Tooling: pnpm and Turborepo, Prettier, ESLint 9, TypeScript 6, dependency-cruiser layer rules, a French and Arabic key parity check, an environment variable check, and gitleaks (pre-commit hook and CI scan).
- A CI workflow (`.github/workflows/ci.yml`) with the jobs `verify`, `integration`, `e2e`, `gitleaks` and `pr-title`, and the deployment jobs `deploy-preview` and `deploy-production`. Dependabot, a pull request template and a security policy are in place.
- The `main` branch is protected by a repository ruleset: changes arrive through pull requests with the required checks, and direct pushes are refused.

## Planned

### Lot 1: Authentication and accounts

TODO (Lot 1): detailed scope. Planned: Better Auth with passkeys, TOTP and recovery codes, invitation-only accounts (no public sign-up), and the `pnpm hessabi:init` account initialisation script.

### Lot 2: Ledger domain and append-only log

TODO (Lot 2): detailed scope. Planned: ledgers, members, operations, obligations, allocations, balances, favours and comments. An append-only, hash-chained event log, protected by triggers, privileges and row-level security.

### Lot 3

TODO (Lot 3): scope not yet written down.

### Lot 4: Notifications, statements and backups

TODO (Lot 4): detailed scope. Planned: cron routes, a notification outbox sent after the response, a monthly PDF statement by e-mail, exports, encrypted backups and Web Push.

### Lot 5: Hardening

TODO (Lot 5): detailed scope. Planned: a full nonce-based Content Security Policy, OWASP ZAP, Lighthouse CI and accessibility checks (axe). Release automation (release-please) is planned for Lot 5 or later.

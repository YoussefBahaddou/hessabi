# Hessabi

Hessabi is a private ledger of debts, advances, expenses and services shared by exactly two people. Every entry that creates or increases a debt needs the other member's approval (double validation), and the history is append-only: errors are corrected by a reversal, never by editing or deleting.

## Status

Step 1 (foundation) complete; business features start in Lot 1.

## Stack

| Layer           | Choice                                                                 |
| --------------- | ---------------------------------------------------------------------- |
| Language        | TypeScript 6.0.3, `strict`                                             |
| Runtime         | Node.js 26.13.1 (`engines.node` 26.x)                                  |
| Package manager | pnpm 11.29.0                                                           |
| Monorepo        | pnpm workspaces + Turborepo 2.11.13                                    |
| Framework       | Next.js 16.4 (App Router) + React 19.3                                 |
| UI              | Tailwind CSS 4.3 + shadcn/ui 4.23.0 (CLI), logical (RTL-safe) classes  |
| i18n            | next-intl 4.16 (French by default, Arabic right-to-left)               |
| DB / ORM        | PostgreSQL 18 on Neon Free; Prisma 7.10.1 with a driver adapter        |
| Tests           | Vitest 5.1 (unit, integration); Playwright 1.65 (end-to-end, Chromium) |
| CI/CD           | GitHub Actions (`.github/workflows/ci.yml`), pinned by commit SHA      |
| Hosting         | Vercel Hobby, function region `fra1`; Neon in AWS eu-central-1         |

## Repository layout

```text
hessabi/
├── apps/
│   ├── web/            Next.js: pages, server actions, API routes
│   └── mobile/         Expo app (planned, phase 2)
├── packages/
│   ├── core/           domain and use cases, zero external dependencies
│   ├── infra/          adapters: e-mail (Gmail SMTP Mailer); more later
│   ├── db/             Prisma schema, SQL migrations, role bootstrap
│   ├── api-client/     typed API client for web and mobile (planned)
│   ├── ui/             shared UI components (shadcn/ui) and design tokens
│   └── config/         shared TypeScript and ESLint presets
├── tools/
│   ├── scripts/        repository scripts (i18n and env checks, smoke test)
│   ├── init/           account initialisation (planned, Lot 1)
│   └── verify-chain/   offline verifier for JSON exports (planned, Lot 2 to 4)
├── docs/               architecture, ADRs, security, runbook, environment
├── .github/            CI and deployment workflow, Dependabot, PR template
├── CLAUDE.md           rules for AI-assisted sessions
└── package.json, pnpm-workspace.yaml, pnpm-lock.yaml, turbo.json
```

## Local setup (Windows, PowerShell)

Prerequisites: Node.js 26.13.1 and pnpm 11.29.0 (Node 26 has no Corepack, so pnpm is installed with `npm install --global pnpm@11.29.0`).

```powershell
git clone https://github.com/YoussefBahaddou/hessabi.git
Set-Location hessabi
pnpm install
Copy-Item apps/web/.env.example apps/web/.env.local
pnpm dev
```

Then edit `apps/web/.env.local` and set the values for your own development database. The variables are listed in [docs/environment.md](docs/environment.md). Never commit a `.env*` file other than `.env.example`.

## Scripts

- `pnpm verify`: format check, i18n check, environment check, layer rules, then lint, typecheck and unit tests for every package.
- `pnpm test`: unit tests (Vitest) of every package that has them.
- `pnpm test:int`: database privilege integration test. It needs the two `TEST_*` database URLs; without them the test is skipped, and CI fails on a skipped test.
- `pnpm test:e2e`: end-to-end test (Playwright, Chromium) against the built application.
- `pnpm build`: builds every package that has a build step (Prisma client generation, Next.js).
- `pnpm format`: formats the repository with Prettier.
- `pnpm depcruise`: checks the layer rules with dependency-cruiser.
- `pnpm check:i18n`: French and Arabic keys must be identical, and no physical left or right classes are allowed.
- `pnpm check:env`: every environment variable read by the code must be documented in `docs/environment.md`.

## Documentation

- [docs/architecture.md](docs/architecture.md): layers, deployment model, what exists and what is planned.
- [docs/adr/README.md](docs/adr/README.md): architecture decision records (index).
- [docs/security.md](docs/security.md): security controls and secret inventory.
- [docs/runbook.md](docs/runbook.md): deploy, roll back, rotate a secret, restore.
- [docs/environment.md](docs/environment.md): every environment variable.
- [SECURITY.md](SECURITY.md): how to report a vulnerability.
- [CONTRIBUTING.md](CONTRIBUTING.md): conventions for commits, branches, pull requests and decisions.

## License

All rights reserved (no license granted) until decided.

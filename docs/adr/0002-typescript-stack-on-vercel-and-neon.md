# ADR-0002: TypeScript stack on Vercel and Neon

- Status: Accepted
- Date: 2026-12-01

## Context

- **What the product needs:**
  - A web application for two members, used on Android and iPhone phones and on desktop browsers (spec §1, §2).
  - A later mobile app that reuses the same back end through an API v1 (spec §12.8, PORT-01).
  - Zero running cost: 0 DH per month for two users (objective O6, COUT-01, spec §13).
  - A public portfolio repository with CI/CD, tests and documentation (objective O7).
  - Hosting that can move to a Docker server in less than a day (PORT-02).
- **The open point.** Spec §12.1 proposes TypeScript end to end: Next.js on Vercel, PostgreSQL on Neon, Prisma and Better Auth. But spec §18.2 still listed the stack as open, "to decide before Lot 0": confirm TypeScript, or move the back end to ASP.NET Core to support a .NET job search. Hypothesis H10 (spec §18.1) assumes TypeScript. Audit F-01 rated this a blocker for the first work package.
- **Platform facts** (spec §12.1 and §13; Neon limits and Vercel regions re-checked on 2026-11-25):
  - On Vercel, ASP.NET Core runs only through the container runtime, which is still in beta.
  - Neon Free never expires. It allows 1 GB of storage per project, 100 CU-hours per month and 10 branches. It scales to zero after 5 minutes of inactivity (this cannot be turned off). New projects use PostgreSQL 18.
  - Supabase pauses free projects after one week of inactivity.
  - Vercel Hobby is free for personal, non-commercial use. It allows a single function region, and new projects default to `iad1` (Washington, D.C.).
- **Naming.** The specification uses an earlier working name for the product. See the rename note below.

## Decision

The project owner took decision D1 on 2026-11-25: **TypeScript end to end.**

- **Language:** TypeScript in strict mode everywhere: web, API, domain, tests and scripts.
- **Application:** a single Next.js App Router application on **Vercel Hobby**. It serves the UI, the server actions, `/api/v1` (for the future mobile client) and `/api/cron`.
- **Database:** PostgreSQL 18 on **Neon Free**, in AWS eu-central-1 (Frankfurt). Vercel functions run in `fra1` (Frankfurt), next to the database (audit F-07). The deployment ADR configures and verifies the region.
- **Data access:** Prisma ORM. The pinned line is in [ADR-0003](0003-monorepo-and-toolchain.md); the roles, migrations and driver adapter get their own database ADR.
- **Authentication (Lot 1):** Better Auth with passkeys, TOTP and recovery codes, and public sign-up disabled.
- **Supporting libraries (spec §12.1):** Zod, next-intl, Tailwind CSS with shadcn/ui, Vitest and Playwright. Exact versions are in ADR-0003, and each task records the version it installs.
- **Architecture:** light hexagonal, ports and adapters (spec §12.2). The domain and use cases live in a framework-independent package, so changing the web framework or the back-end language would not touch the business rules.

### Rename note

The specification calls the product "Thiqa", an earlier working name (spec §18.1, hypothesis H8: "Nom de code « Thiqa »", meaning "code name Thiqa", with the fallback "rename"). The product is named **Hessabi**. Every identifier derived from the working name is renamed (audit F-46):

- the repository folder `thiqa/` becomes `hessabi/`;
- the database roles `thiqa_app` and `thiqa_migrator` become `hessabi_app` and `hessabi_migrator`;
- the script `pnpm thiqa:init` becomes `pnpm hessabi:init`;
- the package scope is `@hessabi/*`.

The former name appears in this note only. The specification files themselves are never edited.

## Consequences

### Positive

- One language and one deployment for the UI and the API. The domain package can be shared with the future Expo app (spec §12.8).
- Next.js is native on Vercel: there are no containers or servers to manage, and every pull request can get a preview deployment.
- 0 DH per month for two users, within the free tiers (spec §13).
- Neon branches give isolated databases for development, previews and production.
- Portability: standard Next.js and standard PostgreSQL can move to a Docker host (PORT-02).

### Negative

- The stack departs from the .NET stack targeted by the job search. The specification accepts this trade-off (spec §12.1). The framework-independent core keeps a later ASP.NET Core back end possible without changing the architecture (H10 fallback).
- The project depends on free tiers that may change (spec §16). Portability and external backups (Lot 4) mitigate this.
- Vercel Hobby is for personal, non-commercial use. Private use by two members fits; any commercial use would need a paid plan.
- Neon scales to zero, so the first request after inactivity is slow. It is measured against PERF-03 (under 3 s).
- Hobby allows one function region, so every function runs in `fra1`.
- Fast-moving ecosystem: some "latest" versions are traps (a Prisma 8 release candidate, TypeScript 7, ESLint 10) and need explicit pins (ADR-0003).

## Alternatives considered

- **ASP.NET Core back end** (with Next.js or another front end): on Vercel only through the beta container runtime. That means a second service or host, two languages and two deployments, which does not fit a zero-cost single deployment. It would support the .NET job search, and the hexagonal core keeps the option open.
- **NestJS API as a separate service:** a second service to host (spec §12.1).
- **Supabase instead of Neon:** free projects pause after one week of inactivity (spec §13), and two members may not use the app for a week.
- **Auth.js instead of Better Auth:** its passkey provider is experimental and discouraged for production (spec §12.1).

## References

- Specification (private): §1.3 (O6, O7), §2, §10 (PERF-03, PORT-01, PORT-02, COUT-01), §12.1, §12.2, §12.3, §12.8, §13, §16, §18.1 (H8, H10), §18.2 (open point "stack").
- Audit (private): F-01 (stack decision, blocker), F-07 (function region), F-46 (renaming); decision D1.
- Neon plans: https://neon.com/docs/introduction/plans (checked 2026-11-25)
- Neon PostgreSQL version support: https://neon.com/docs/postgresql/postgres-version-support (checked 2026-11-25)
- Vercel function regions: https://vercel.com/docs/functions/regions (checked 2026-11-25)

# CLAUDE.md

Rules for AI coding sessions working in this repository. This file is public: it contains no personal data and no secrets.

## Product

- The product is **Hessabi**: a private ledger shared by exactly two members. Every entry that creates or increases a debt needs the other member's approval, and the history is append-only.
- Always use the product name **Hessabi**, never the specification's former working name: not in code, docs, commits or comments (see [ADR-0002](docs/adr/0002-typescript-stack-on-vercel-and-neon.md)).

## Read first

- If the local `TASKS/` folder exists, read `01-CONTEXT.md` in the highest-numbered `TASKS/step-<n>/` folder first, and follow its "How to work on a task" section.
- Architecture decisions are in [`docs/adr/`](docs/adr/README.md). Version pins and supply-chain rules: [ADR-0003](docs/adr/0003-monorepo-and-toolchain.md).

## Private files (never in Git)

- `TASKS/` and the two specification files at the repository root (`Cahier des Charges*`, `.md` and `.pdf`) are local-only and git-ignored.
- Never commit, stage, force-add (`git add -f`), modify, move, rename or reformat them.
- Stage explicit paths (`git add <path> ...`) and review `git status` before every commit. Never use `git add -A` or `git add .` without reviewing what they stage.

## Secrets

- Never read, print, paste or log the contents of `.env*` files or any secret (tokens, passwords, connection strings). Only `.env.example` files, with fake placeholder values, are tracked.
- When a step needs a secret, stop and hand that step to the human.
- No secret is needed at build time: server environment variables are validated lazily, at runtime.

## Shell: Windows PowerShell

- Commands for the developer machine are PowerShell: one command per line; no `&&`, `||`, ternaries or `??`; no bash syntax (`export`, `rm -rf`, `cp -r`, `mkdir -p`).
- After critical native commands, check `if ($LASTEXITCODE -ne 0) { throw "<step> failed" }`.
- Quote paths that contain spaces or accents, and use `-LiteralPath` for file names with special characters.
- `--` is dropped when a command goes through a `.ps1` shim such as `pnpm.ps1`. Use `pnpm --filter <package> exec <bin> <flags>` instead of `pnpm run <script> -- <flags>`.
- `&&` inside `package.json` scripts is fine: pnpm runs scripts with `cmd.exe` or `sh`, not PowerShell.

## Packages

- pnpm only: never npm, Yarn or Corepack.
- Add dependencies with `--save-exact` and a full version (`name@x.y.z`). Pick the newest patch within the pinned major.minor that is at least 7 days old (`minimumReleaseAge`).
- Vet every new or changed dependency with `node tools/scripts/vet-package.mjs` before and after installing it (ADR-0009).
- Supply-chain settings live in `pnpm-workspace.yaml`, never in `.npmrc`. Approve each dependency build script explicitly in `allowBuilds`.
- Keep `pnpm-lock.yaml` committed. CI installs with `--frozen-lockfile`.
- Never install `prisma@latest` (a Prisma 8 pre-release), TypeScript 7 or ESLint 10 (see ADR-0003).

## Git

- Conventional Commits: `<type>(<scope>): <imperative summary>`, lower case, at most 72 characters.
- One branch (`t<n>-<short-slug>`) and one pull request per task, squash-merged once every check is green. Until the GitHub remote exists, tasks commit directly on local `main`.
- Never force-push `main` and never rewrite published history.

## Code

- TypeScript `strict`. The domain package (`packages/core`) has no framework, database or I/O dependency. Outer layers depend on inner layers, never the reverse.
- Money is an integer number of dirhams. Never use floating-point numbers for amounts.
- Write logical CSS only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, `text-end`) so that the Arabic right-to-left layout works.
- Every structural decision gets an ADR in `docs/adr/`. An accepted ADR is never rewritten: a new ADR supersedes it.

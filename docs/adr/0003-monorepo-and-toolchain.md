# ADR-0003: Monorepo and toolchain pins

- Status: Accepted
- Date: 2026-12-01

## Context

- **Monorepo choice.** Spec §12.1 chooses "pnpm workspaces and Turborepo", so that web and mobile share one core and builds are cached. Spec §12.4 defines the layout: `apps/`, `packages/`, `tools/`, `docs/`, `.github/`.
- **Two environments, same result.** One developer works on Windows with PowerShell, and CI runs on Linux. Both must get identical installs from the same lockfile.
- **Version traps.** In November 2026 several "latest" versions break a naive scaffold (npm registry, checked 2026-11-25):
  - `prisma@latest` is `8.0.0-rc.35`, a release candidate, while `@prisma/client@latest` is `7.10.1`. Mixing majors breaks client generation, and Better Auth's Prisma adapter does not support Prisma 8 yet (audit F-04).
  - `typescript@latest` is `7.0.2`, but typescript-eslint 8.74 requires `typescript >=4.8.4 <6.1.0` (audit F-05).
  - `eslint@latest` is `10.15.0`, but the plugins that eslint-config-next 16.4 depends on (react, jsx-a11y, import) support ESLint 9 at most (audit F-06).
- **pnpm 11 changed its defaults** (audit F-30):
  - `strictDepBuilds` is `true`;
  - `minimumReleaseAge` is `1440` (one day);
  - `.npmrc` is read only for auth and registry settings;
  - `onlyBuiltDependencies` was replaced by `allowBuilds`.
- **Node.js 25 and later no longer ship Corepack** (audit F-31).
- **Threat "dependency compromise"** (spec §11.1). The specification's countermeasures are a lockfile, Dependabot, CodeQL and GitHub Actions pinned by commit SHA. A malicious release is often discovered and removed within days of publication.
- **Turborepo 2 runs tasks in strict environment mode:** environment variables that are not declared are filtered out (audit F-29).
- **Git for Windows** converts line endings to CRLF by default (audit F-51).

## Decision

### Workspace layout

- We use **pnpm workspaces with Turborepo 2**. The workspace globs are `apps/*`, `packages/*` and `tools/*`; `tools/scripts` (repository scripts) is an addition to spec §12.4.
- The **root package** `hessabi` (private, version `0.0.0`) only orchestrates. Its scripts call `turbo run <task>`, and its dev dependencies are repository-wide tools only.
- **Internal packages** use the `@hessabi/*` scope: `@hessabi/web`, `@hessabi/core`, `@hessabi/db`, `@hessabi/infra`, `@hessabi/ui` and `@hessabi/config`. They are private, never published, and referenced through the `workspace:` protocol.
- Internal packages are **just-in-time**:
  - their `exports` point to TypeScript source (`./src/index.ts`);
  - Next.js compiles them through `transpilePackages`, and Vitest reads TypeScript directly;
  - they have no build step. The one exception is `@hessabi/db`, whose `build` script runs `prisma generate` (output in `src/generated/`, git-ignored).

### Task graph (`turbo.json`)

| Task        | `dependsOn` | Cached outputs                                                      | Cache             |
| ----------- | ----------- | ------------------------------------------------------------------- | ----------------- |
| `build`     | `^build`    | `.next/**` (except `.next/cache/**`), `dist/**`, `src/generated/**` | yes               |
| `typecheck` | `^build`    | none (logs only)                                                    | yes               |
| `lint`      | `^build`    | none (logs only)                                                    | yes               |
| `test`      | `^build`    | `coverage/**`                                                       | yes               |
| `test:e2e`  | `build`     | none                                                                | no                |
| `dev`       | `^build`    | none                                                                | no (`persistent`) |

- `^build` first builds a package's dependencies. In practice that means `prisma generate` in `@hessabi/db`, so type checking, linting, tests and the dev server always see a generated Prisma client. Giving `dev` this dependency too is a deliberate addition to the initial plan.
- **Strict environment mode is stated explicitly** (`"envMode": "strict"`, the Turborepo 2 default). Every variable a task reads must be declared in `turbo.json` (`env`, `globalEnv` or `passThroughEnv`) (audit F-29).
- `globalDependencies: [".node-version"]`: changing the Node version invalidates every cached task.
- `$schema` points to the schema shipped with the installed `turbo` (`./node_modules/turbo/schema.json`), so editor validation always matches the pinned version.
- Root-level tasks (`//#task`) are not used: each package defines its own scripts.

### Toolchain pins

| Tool                                                | Pin                                  | Where                                                                  | Reason                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                                             | `26.13.1`                            | `.node-version` (local check, CI `setup-node`); `engines.node: "26.x"` | Active LTS (released 2026-11-10) and Vercel's default runtime for new projects since 2026-10-29. `engines` names the major line, not an open range such as `>=20`, which Vercel would move to the next major automatically.                                                                                                                                                 |
| pnpm                                                | `11.29.0`                            | `packageManager`                                                       | Node 26 has no Corepack (audit F-31): pnpm is installed with `npm install --global pnpm@11.29.0`, and with `pnpm/action-setup` in CI. Not pnpm 12: it is a Rust rewrite (12.0 on 2026-08-26) and was not yet on winget, Scoop or Chocolatey at planning time. Its lockfile and settings are compatible with pnpm 11, so a later upgrade is a small change with its own ADR. |
| Turborepo                                           | `2.11.13`                            | root `devDependencies`, exact                                          | The newest 2.11.x at least 7 days old at install time (published 2026-11-18).                                                                                                                                                                                                                                                                                               |
| TypeScript                                          | `6.0.3`                              | installed in the TypeScript presets task                               | Not 7.x until typescript-eslint supports it (audit F-05).                                                                                                                                                                                                                                                                                                                   |
| ESLint                                              | `9.39.5` (and `@eslint/js` `9.39.5`) | installed in the ESLint presets task                                   | Not 10.x until the plugins used by eslint-config-next support it (audit F-06).                                                                                                                                                                                                                                                                                              |
| Prisma (`prisma`, `@prisma/client`, driver adapter) | `7.10.1` exactly                     | installed in the database task                                         | `prisma@latest` is an 8.0 release candidate: never install `prisma@latest`. Re-evaluate Prisma 8 after Lot 2 (audit F-04).                                                                                                                                                                                                                                                  |

**Version rule for every other dependency:**

- Install the newest patch, within the pinned major.minor, that is at least 7 days old.
- Always pass the full version (`name@x.y.z`) together with `--save-exact`, and record the exact version in the task's journal entry. A range spec keeps its range: on 2026-12-01, `pnpm add --save-exact turbo@2.11` wrote `~2.11.13` despite `saveExact: true`.
- Dependabot proposes upgrades, with a 7-day cooldown.

### Supply-chain settings (`pnpm-workspace.yaml`)

pnpm 11 reads only auth and registry settings from `.npmrc`, so every other setting lives in `pnpm-workspace.yaml`.

| Setting                   | Value   | Effect                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minimumReleaseAge`       | `10080` | A version must be at least 7 days old before pnpm installs it (the pnpm 11 default is 1 day). This leaves time for the community and the registry to detect and remove a malicious release.                                                                                                                                                                                                     |
| `minimumReleaseAgeStrict` | `true`  | If only younger versions satisfy a range, the install fails (in CI) or asks for confirmation (interactive, default "no"). In loose mode, pnpm 11.29 would install the younger version and add it to `minimumReleaseAgeExclude` by itself. pnpm 11.29 already turns strict mode on when `minimumReleaseAge` is set explicitly; we write it down so that the intent survives a change of default. |
| `strictDepBuilds`         | `true`  | The pnpm 11 default, made explicit: a dependency with an unapproved install script fails the install.                                                                                                                                                                                                                                                                                           |
| `allowBuilds`             | `{}`    | Deny by default. Each build script is approved (`name: true`) or explicitly denied (`name: false`) one at a time, with the reason recorded in the task's journal entry and pull request.                                                                                                                                                                                                        |
| `saveExact`               | `true`  | pnpm writes exact versions (no `^` or `~`) to `package.json` when given an exact or bare package spec.                                                                                                                                                                                                                                                                                          |
| `engineStrict`            | `true`  | pnpm refuses to install dependencies whose `engines.node` excludes the running Node version. Verified on pnpm 11.29.0: it also fails the install (`ERR_PNPM_UNSUPPORTED_ENGINE`) when the running Node does not match the project's own `engines.node`; without `engineStrict`, that mismatch is only a warning.                                                                                |

- We also rely on pnpm 11's default `blockExoticSubdeps: true`: transitive dependencies cannot come from Git repositories or tarball URLs.
- `pnpm-lock.yaml` is committed, and CI installs with `pnpm install --frozen-lockfile`.
- **Emergency procedure.** If an urgent security fix is younger than 7 days, add that exact `name@version` to `minimumReleaseAgeExclude` in a dedicated pull request that explains why. Remove the entry once the version is 7 days old.

### Repository hygiene

- `.gitignore` is created before the first `git add`. It excludes the private local-only files (the specification and `TASKS/`, decision D2), dependencies, build output, test artifacts, every `.env*` file except `.env.example`, and personal AI-assistant settings.
- `.gitattributes` normalizes every text file to LF (`* text=auto eol=lf`) and marks common binary types as `binary` (audit F-51).
- `.editorconfig`: UTF-8, LF, 2-space indentation, final newline, and trailing whitespace trimmed (except in Markdown).

## Consequences

### Positive

- Reproducible installs: the same Node, pnpm and lockfile on Windows and in CI, and a fresh clone installs with `--frozen-lockfile`. With `engineStrict`, installing with the wrong Node major fails immediately instead of producing a subtly different install.
- A malicious release must stay undetected for 7 days before it can reach the project, and no dependency install script runs without an explicit approval.
- Turborepo caches tasks, and just-in-time packages need no build step or watcher (stack traces and source maps point at the real source).
- Clear, checkable rules for AI sessions (`CLAUDE.md` links to this record).

### Negative

- Security fixes arrive at least 7 days late, unless the emergency procedure is used.
- Exact pins make every upgrade explicit work (Dependabot pull requests to review).
- Just-in-time packages can only be used by tools that compile TypeScript (Next.js `transpilePackages`, Vitest), and they cannot be published as they are (not needed: every package is private). Packages are type-checked from source, so type-checking time grows with the codebase.
- `engineStrict` can block a dependency that declares an older Node range even though it works. Then pick another version, or record an exception in a new ADR.
- Strict environment mode: a variable that is not declared in `turbo.json` is invisible to tasks. Declaring every variable, plus a check in the Step 1 closure, mitigates this.
- We stay on pnpm 11 while pnpm 12 exists, so a migration ADR will come later.

## Alternatives considered

- **npm or Yarn workspaces:** spec §12.1 chooses pnpm. pnpm's strict `node_modules` layout prevents phantom dependencies, and its supply-chain settings (`minimumReleaseAge`, `allowBuilds`) are exactly what is needed here.
- **Nx instead of Turborepo:** heavier (generators, plugins) for six packages, and spec §12.1 chooses Turborepo.
- **`pnpm -r` scripts without Turborepo:** no task graph and no caching.
- **pnpm 12:** see the pins table.
- **Compiled internal packages** (`tsc` or `tsup` to `dist/`), or **TypeScript project references:** extra build steps and watch processes, with no benefit in a private, application-only monorepo. Reconsider if a package is ever published, or for the mobile app (phase 2).
- **Corepack to pin pnpm:** not shipped with Node 26 (audit F-31).
- **Caret ranges (`^`) with only the lockfile pinning:** `package.json` would no longer say what is installed, and `pnpm update` could move to a new minor silently.
- **Keeping pnpm's 1-day `minimumReleaseAge`:** too short a window to detect a compromised release.
- **`trustPolicy: no-downgrade`** (fail when a new version loses the trust evidence of earlier versions, such as provenance): deferred, to revisit once the dependency set is stable.
- **Node 24 (Maintenance LTS):** Node 26 is the Active LTS line and Vercel's default.

## References

- Specification (private): §11.1 (dependency compromise), §12.1 (monorepo), §12.4 (repository structure), §14.2 (pipeline: install and lockfile check).
- Audit (private): F-04, F-05, F-06 (version traps), F-29 (Turborepo strict environment mode), F-30 (pnpm 11 defaults), F-31 (no Corepack in Node 26), F-51 (Windows line endings).
- pnpm 11.0 release notes: https://pnpm.io/blog/releases/11.0 (checked 2026-11-25)
- pnpm settings: https://pnpm.io/settings
- Turborepo environment variables: https://turborepo.dev/docs/crafting-your-repository/using-environment-variables (checked 2026-11-25)
- Turborepo configuration (`envMode`, `globalDependencies`): https://turborepo.dev/docs/reference/configuration
- Node.js release index: https://nodejs.org/dist/index.json (checked 2026-11-25)
- Vercel, Node.js 26 LTS on Vercel (2026-10-29): https://vercel.com/changelog/node-js-26-lts-is-now-generally-available-on-vercel

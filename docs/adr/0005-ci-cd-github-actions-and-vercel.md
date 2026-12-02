# ADR-0005: CI/CD with GitHub Actions and the Vercel CLI

- Status: Accepted
- Date: 2026-12-02

> Part 1 records the continuous-integration jobs of `.github/workflows/ci.yml`. Part 2 records the deployment jobs in the same workflow: the Vercel CLI, region `fra1`, migrations before deployment, the smoke test and the GitHub environments. Both parts were accepted together.

## Context

- **Goal.** Spec §14 says no code reaches production without a pull request whose checks are all green. The pipeline it describes: install with the lockfile, format, lint, type checking, unit tests, database integration tests, build, end-to-end tests, a secret scan, then deployment. Every later lot relies on this safety net.
- **The repository is public** (decision D2), on GitHub Free. Anyone can open a pull request from a fork, and the workflow files, logs and artifacts are public.
- **Threats** (spec §11.1, "dependency compromise" and "secret leak"):
  - A third-party action is code that runs with the job's token. A Git tag can be moved to a malicious commit after review, as in the `tj-actions/changed-files` compromise of March 2025 (CVE-2025-30066), which exposed secrets in the logs of thousands of repositories.
  - The `pull_request_target` trigger runs with the base repository's token and secrets while it can check out the fork's code ("pwn request").
  - Pull request titles, branch names and bodies are attacker-controlled. Interpolating `${{ github.event.* }}` into a `run:` script turns them into shell code (script injection).
- **The checks already exist locally** (T4 to T17): `pnpm format:check`, `pnpm check:i18n`, `pnpm check:env`, `pnpm depcruise`, `turbo run lint typecheck test`, the privilege integration test `test:int` (ADR-0004), the Playwright test `test:e2e` and the gitleaks pre-commit hook. A hook is local and can be skipped (`--no-verify`), so CI has to enforce it.
- **Database parity** (ADR-0004, audit F-24, F-53). CI uses a vanilla `postgres:18` service container. `packages/db/sql/ci-bootstrap.sql` recreates Neon's owner role `hessabi_migrator` there, so CI can run the **same** `bootstrap:app-role` script that runs on Neon, and then `prisma migrate deploy`.
- **The privilege test skips itself** when its two `TEST_*` URLs are missing, and Vitest then exits 0 (`success: true`, every test "pending"). A misconfigured CI would therefore look green while testing nothing.
- **Playwright waits for `/api/health`** before it starts the tests. That endpoint answers 200 only when it can read `app_meta` as `hessabi_app` (T14). Without a migrated database it answers 503 and the E2E run never starts.
- **Toolchain pins** come from ADR-0003: Node from `.node-version`, pnpm from `packageManager`, `--frozen-lockfile`, gitleaks 8.30.1.
- **Lefthook** installs Git hooks from the root `prepare` script, which runs on every `pnpm install`. `LEFTHOOK=0` disables it.
- **The ruleset** (next tasks) will require these checks by name, and GitHub names a check after the job's `name:`, or after the job ID when there is none.
- **CodeQL** default setup is already enabled in the repository settings (T18). It needs no workflow file.

Facts for part 2 (deployment):

- **Spec §14.2 fixes the order after a merge:** migrations with the migrator role, then the production deployment, then a smoke test. Spec §11.5 says the migrator is used only by CI.
- **Vercel's Git integration cannot keep that order** (audit F-08). It starts a build as soon as a commit is pushed, in parallel with CI and before migrations have run. Running `prisma migrate deploy` inside the Vercel build instead would put the migrator's connection string in Vercel, where every build (and every dependency script that runs during it) could read it.
- **Region** (audit F-07). Vercel functions run in `iad1` (Washington, D.C.) by default, but Neon runs in AWS eu-central-1 (Frankfurt). Every database round trip would cross the Atlantic. Vercel Hobby allows exactly one function region. The `x-vercel-id` response header and Vercel's `VERCEL_REGION` runtime variable show where a function ran.
- **Vercel Hobby, Standard Protection** (audit F-33). Preview deployments, and the generated URL of every deployment, are behind Vercel Authentication. The production domain is public. "Protection Bypass for Automation" gives a secret that, sent as the `x-vercel-protection-bypass` header, lets automation through. Vercel also exposes it to the deployment as `VERCEL_AUTOMATION_BYPASS_SECRET`.
- **Neon Free** allows 10 branches per project. One branch per pull request would exhaust it, so the project has three: `main` (production), `preview` (shared by every pull request, test data only) and `dev` (the developer's laptop) (ADR-0004).
- **Sensitive Vercel variables** cannot be read back after creation, so `vercel pull` may not receive them (audit F-28, unverified). The application therefore needs no secret at build time. Server variables are validated lazily, at runtime (T15). `DATABASE_URL` (the pooled `hessabi_app` URL) exists only in Vercel, per environment, marked Sensitive, and is injected into the functions at runtime.
- **The `/api/health` endpoint** (T7, T14) returns `status`, `commit` (`APP_COMMIT_SHA`, inlined by `next.config.ts` at build time, `local` when absent), `region` (`VERCEL_REGION`) and `checks.database` (it reads `app_meta` as `hessabi_app`). It answers 200 only when the database check passes, otherwise 503.
- **The T22 setup (done by the human):** the Vercel project `hessabi` (root directory `apps/web`, Node.js 26.x, no Git repository connected), and the GitHub environments `preview` (no restriction) and `production` (deployment branches: `main` only). Each environment holds the secrets `VERCEL_TOKEN`, `VERCEL_AUTOMATION_BYPASS_SECRET` and `MIGRATOR_DATABASE_URL` (the **direct** URL of the matching Neon branch) and the variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`. `production` also has the variable `PRODUCTION_URL`.

## Decision

### Workflow

- One workflow, `.github/workflows/ci.yml`, named `CI`. Later tasks start it with `gh workflow run ci.yml`.
- Triggers:
  - `pull_request` to `main`, with the activity types `opened`, `synchronize`, `reopened` **and `edited`**. The squash commit takes the pull request's title, so the title check must run again when the title changes after the other checks have passed. An edit re-runs every job, not only `pr-title`: a run that skipped the other jobs would report them as "skipped", and a skipped required check counts as passing, which would hide an earlier failure.
  - `push` to `main`: the merged result is checked again (the deployment jobs of part 2 hang off this run).
  - `workflow_dispatch`: a manual re-run.
- **No `pull_request_target`, ever.** Fork pull requests run with a read-only token and no secrets, which is all these jobs need.

### Jobs

The job ID **is** the check name: no job has a `name:` override. Renaming a job is a breaking change to the ruleset.

| Job (check)   | What it runs                                                                                                                                                                                            | Timeout |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `verify`      | `pnpm format:check`, `pnpm check:i18n`, `pnpm check:env`, `prisma generate` (`turbo run build --filter @hessabi/db`), `pnpm depcruise`, then `pnpm turbo run lint typecheck test`                       | 15 min  |
| `integration` | `postgres:18` service → `ci-bootstrap.sql` → `bootstrap:app-role` with a runtime password → `migrate:deploy` → `test:int`, then an assertion that every test ran and passed                             | 15 min  |
| `e2e`         | the same database preparation → `turbo run build --filter @hessabi/web` → `playwright install --with-deps chromium` → `test:e2e` against `next start`; on failure, the HTML report is uploaded (7 days) | 20 min  |
| `gitleaks`    | full-history checkout → the official 8.30.1 tarball, verified twice → `gitleaks git --redact --exit-code 1 .`                                                                                           | 10 min  |
| `pr-title`    | pull requests only: the title must match `^(feat\|fix\|docs\|style\|refactor\|perf\|test\|build\|ci\|chore\|revert)(\([a-z0-9-]+\))?!?: .{1,72}$`                                                       | 5 min   |

- **The jobs are independent and run in parallel** (no `needs:`). Each one reports its own required check as early as possible, and a lint failure does not hide an E2E failure.
- `verify` runs the same commands as `pnpm verify`, one step per check, so the failing check is visible at a glance in the job's steps.
- **The Prisma client is generated before `depcruise`.** `packages/db/src` imports the generated client (`src/generated/`, git-ignored), and dependency-cruiser reports an import it cannot resolve as an error (`not-to-unresolvable`). On a fresh checkout nothing has run `prisma generate` yet; the first CI run failed on exactly this. `turbo run lint typecheck test` then reuses that build from turbo's local cache.
- Every job runs directly on `ubuntu-latest` (no `container:`), so a service is reachable at `localhost:5432`.

### Shared setup and caching

- The same four steps in `verify`, `integration` and `e2e`: `actions/checkout` → `pnpm/action-setup` (no `version:`: it reads `packageManager`) → `actions/setup-node` (`node-version-file: .node-version`, `cache: pnpm`) → `pnpm install --frozen-lockfile`. pnpm must be installed before `setup-node`, which calls it to locate the store.
- **The only cache is pnpm's store**, keyed by `setup-node` on the lockfile hash. A store entry is content-addressed and checked against the lockfile's integrity hashes, so a stale or poisoned cache cannot change what is installed. GitHub scopes caches written by a pull request to that pull request.
- Not cached: Turborepo outputs (no remote cache: each job builds from a clean checkout, so a cache cannot hide a missing declaration), and Playwright browsers (`--with-deps` also installs system packages, which a cache would not restore).
- Workflow-level `env`: `LEFTHOOK: 0` (no Git hooks on the runner), `TURBO_TELEMETRY_DISABLED: 1`, `NEXT_TELEMETRY_DISABLED: 1`.
- `defaults.run.shell: bash`. An explicit `bash` runs with `-eo pipefail`. The implicit default (`bash -e`) has no `pipefail`, so a failing command piped into another one would go unnoticed.

### Database in CI

- `integration` and `e2e` each start a disposable `postgres:18` service (health check `pg_isready`). The superuser password `postgres` and the migrator password `ci-migrator` (from `ci-bootstrap.sql`) are throwaway values for a container that lives a few minutes and is reachable only from the runner. They are not secrets.
- **The `hessabi_app` password is generated at runtime** (`openssl rand -hex 32`, 64 lowercase hexadecimal characters, which is what the bootstrap script requires). It is masked (`::add-mask::`) before it is written to `$GITHUB_ENV`, and no password for this role exists in the repository.
- The role is created with the production script `pnpm --filter @hessabi/db run bootstrap:app-role`, so every CI run also tests that script and its least-privilege check.
- **Skipped tests fail the job.** `test:int` writes a Vitest JSON report, and the next step fails unless more than 0 tests ran, every test passed, and none was skipped or "todo". The exact count is not asserted, so adding a test needs no workflow change.
- `e2e` connects the app as `hessabi_app` (`DATABASE_URL`), so `/api/health` is tested on its real path (`database: ok`) instead of pointing Playwright at another route. The build itself still needs no database (T15).
- The database steps are repeated in both jobs instead of moving into a local composite action: six lines of YAML do not yet justify another file. Revisit if a third job needs them.

### Security

- **Every action is pinned to a full 40-character commit SHA**, with its release in a comment (`# vX.Y.Z`). Annotated tags are dereferenced to the commit they point to. SHAs resolved on 2026-12-02 with `gh api repos/<owner>/<repo>/git/ref/tags/<tag>`:

  | Action                    | Release | Commit SHA                                                                          |
  | ------------------------- | ------- | ----------------------------------------------------------------------------------- |
  | `actions/checkout`        | v7.0.1  | `3d3c42e5aac5ba805825da76410c181273ba90b1`                                          |
  | `actions/setup-node`      | v7.1.0  | `949feb2413d6458794dcd2491c4babbbce0c15c1`                                          |
  | `pnpm/action-setup`       | v6.1.1  | `73e46992e05b19abd31f2f3c20e0e7370d762115` (annotated tag `9bbca1e9…` dereferenced) |
  | `actions/upload-artifact` | v7.0.2  | `cf430e030ddbb5b0abf93d22962f4752f3646cd9`                                          |

  Dependabot (`github-actions` ecosystem, next task) proposes SHA updates and keeps the comments in step.

- **Least privilege.** The workflow sets `permissions: contents: read`, and no job widens it. The five CI jobs use no secret and no environment. Only the two deployment jobs (below) do.
- **`persist-credentials: false`** on every checkout. The token is not left in `.git/config`, where a later step (a dependency script, a test) could read it.
- **No `${{ github.event.* }}` inside `run:`.** The only use is `TITLE: ${{ github.event.pull_request.title }}` in the `env:` of the `pr-title` step. The script reads `"${TITLE}"`, a quoted shell variable, and matches it with `[[ … =~ … ]]`, which never evaluates it. Other expressions in `run:` blocks are not used either; runner paths come from `$RUNNER_TEMP` and `$GITHUB_ENV`.
- **gitleaks without a third-party action.** The job downloads `gitleaks_8.30.1_linux_x64.tar.gz` and `gitleaks_8.30.1_checksums.txt` from the official release (`github.com/gitleaks/gitleaks/releases`) and checks the tarball twice: against the checksums file (`sha256sum --check --ignore-missing --strict`), and against the SHA-256 pinned in the workflow (`551f6fc8…f2470eb`, equal to the checksums file and to GitHub's asset digest on 2026-12-02). The pinned hash catches a replaced release asset, which the checksums file alone, published next to it, cannot. The scan uses `fetch-depth: 0` (every commit), the repository's `.gitleaks.toml` (default rules, no allowlist) and `--redact` (a finding never reaches the public log).
- **Concurrency:** `group: ci-${{ github.ref }}`, `cancel-in-progress` only for pull requests. A new push to a pull request cancels the superseded run. Runs on `main` are never cancelled while they run.
- **Timeouts** on every job (table above), well below GitHub's 6-hour default, so a hung server or browser cannot burn minutes or block a merge for hours.

### Deployment (part 2)

**Model.** GitHub Actions deploys with the Vercel CLI, using prebuilt deployments. Vercel never builds from Git.

- `apps/web/vercel.json` sets `"regions": ["fra1"]` (Frankfurt, next to Neon) and `"git": { "deploymentEnabled": false }`. No repository is connected in Vercel either (T22), so Git deployments are switched off in two independent places.
- The CLI is `vercel` 66.6.0, an exact root devDependency installed from the lockfile, and is run with `pnpm exec vercel`. It is not fetched with `npx` or `pnpm dlx` at run time. Its only dependency build script, `esbuild`'s postinstall, is not allowed (`allowBuilds: esbuild: false` in `pnpm-workspace.yaml`). It only validates the binary, which esbuild finds through its optional `@esbuild/<platform>` package anyway.

**Jobs.** Both are added to `ci.yml`, so they run after the checks of the same run:

| Job                 | Runs when                                                                                         | `needs:`                                   | Environment                                                |
| ------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------- |
| `deploy-preview`    | `pull_request` whose head repository is this repository, and whose actor is not `dependabot[bot]` | `verify`, `integration`, `e2e`             | `preview` (URL: the deployment URL)                        |
| `deploy-production` | `push` or `workflow_dispatch` on `refs/heads/main`                                                | `verify`, `integration`, `e2e`, `gitleaks` | `production` (restricted to `main`; URL: `PRODUCTION_URL`) |

- Fork pull requests and Dependabot runs receive no environment secrets. Without the condition, the job would fail instead of being skipped.
- A deployment starts only when its checks have passed. A failed or skipped `needs:` job skips the deployment.
- The deployment jobs are **not** required checks in the ruleset: a skipped deployment (a Dependabot or fork pull request) must not block a merge. In practice, a same-repository pull request is merged only when its `deploy-preview` is green (`gh pr checks` lists it).

**Steps (identical order in both jobs; production adds `--prod`):**

1. Checkout (`persist-credentials: false`), pnpm, Node, `pnpm install --frozen-lockfile`. No secret is in the environment yet, so dependency scripts cannot read one.
2. `pnpm --filter @hessabi/db run migrate:deploy` with `MIGRATOR_DATABASE_URL`: the direct URL of the Neon `preview` or `main` branch, as `hessabi_migrator`. `prisma migrate deploy` only applies committed migrations, takes a PostgreSQL advisory lock, and runs each migration in a transaction.
3. `vercel pull --yes --environment=<preview|production>`: project settings and non-sensitive variables, into the git-ignored `.vercel/`.
4. `pnpm turbo run build --filter @hessabi/db` (`prisma generate`; no database, no secret). `vercel build` uses the Vercel project's Next.js preset, which runs `pnpm run build` (`next build`) in `apps/web` and not Turborepo. Without this step, the git-ignored Prisma client (`packages/db/src/generated/`) would not exist, and the build would fail with `Module not found: ./generated/prisma/client.ts`. That is what the first `deploy-preview` run did. It is the same cause as the `verify` step "Generate the Prisma client" (part 1).
5. `vercel build` (`vercel build --prod` for production) with `APP_COMMIT_SHA=${{ github.sha }}`. It runs from the repository root. The project's root directory is `apps/web`, and the build includes the workspace packages (`transpilePackages`). **No secret is needed at build time** (T15).
6. `vercel deploy --prebuilt` (`--prebuilt --prod`). It uploads `.vercel/output` and prints the deployment URL, which must match `https://….vercel.app` or the step fails. The URL becomes the step output and the preview environment's URL.
7. `node tools/scripts/smoke.mjs <url>` (below). Production runs it twice: on the deployment URL (with the bypass header) and on `PRODUCTION_URL` (without it: the production domain must be public).
8. A job summary with the URLs and the final smoke line (`if: always()` once a URL exists).

**Same environment for build and deploy.** `vercel pull --environment=production`, `vercel build --prod` and `vercel deploy --prebuilt --prod` go together, as do the three preview commands. A preview build deployed with `--prod` (or the reverse) would carry the other environment's settings, and the CLI refuses some of these mixes.

**Commit SHA.** `github.sha` is the merged commit on `main`. On a pull request it is the test merge commit (`refs/pull/<n>/merge`), which is what CI checked out and built. `APP_COMMIT_SHA` reaches `next build` through the step's environment: `vercel build` → `pnpm run build` → `next build` → `next.config.ts` (`env.APP_COMMIT_SHA`, inlined at build time). The smoke test compares the deployed value with the expected SHA, so a missing variable (`commit=local`) fails the deployment. Turborepo is not on this path. Its `APP_COMMIT_SHA` declaration (`turbo.json`, strict mode) matters only for `turbo run build` (CI `e2e`, local builds).

**Secrets.**

- Secrets exist only as GitHub **environment** secrets (`preview`, `production`), never as repository secrets. `production` accepts only `main`, so neither a pull request nor another branch can read production secrets.
- `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` are environment **variables** (`vars`). They identify the project and are not secret.
- Each secret is given only to the step that uses it, through `env:`: `MIGRATOR_DATABASE_URL` to the migration step, `VERCEL_TOKEN` to the three `vercel` steps (passed as `--token "$VERCEL_TOKEN"`), and `VERCEL_AUTOMATION_BYPASS_SECRET` to the smoke steps. No `${{ secrets.* }}` appears inside a `run:` script. GitHub masks the values in the logs.
- **The migrator never lives in Vercel.** Vercel holds only `DATABASE_URL` for `hessabi_app` (Sensitive, per environment). A compromised build, dependency or function can reach the database only with the runtime role's privileges, which cannot change the schema or (from Lot 2) rewrite the event log (ADR-0004). This is spec §11.5's "migrator used only by CI".

**Smoke test contract** (`tools/scripts/smoke.mjs`, Node only, no dependency):

- Usage: `EXPECTED_COMMIT=<40-hex SHA> node tools/scripts/smoke.mjs <baseUrl>`. The variable `VERCEL_AUTOMATION_BYPASS_SECRET` is optional and is sent as `x-vercel-protection-bypass`.
- It calls `GET <baseUrl>/api/health` up to 6 times. The waits between attempts are 2, 4, 8, 16 and 32 s (about a minute in total), because the Neon compute may be asleep (5-minute suspend) or the production alias may still be moving. Each request has a 15 s timeout.
- It passes only on HTTP 200, `status = "ok"`, `checks.database = "ok"`, `region = "fra1"` and `commit = EXPECTED_COMMIT`. Any other answer (another status, a redirect, a timeout, non-JSON) is retried and then fails.
- Redirects are not followed (`redirect: "manual"`). A redirect to Vercel's login page is a failure, and the bypass header is never sent to another host.
- Output: one line per failed attempt, then one `smoke PASS …` line (status, database, region, commit, `x-vercel-id`, attempts, latency) or one `smoke FAIL …` line. It never prints the secret. Exit code 0 pass, 1 fail, 2 usage error. Only `https` URLs are accepted, except `http://localhost` for local use.

**Failure behaviour.** Every `run:` step uses bash with `-eo pipefail`, so any failing command fails the job. Each smoke step pipes into `tee`, and `pipefail` keeps the script's exit code.

- A migration fails: nothing is built or deployed, and the job fails. The previous deployment keeps serving (on the old schema, or on a partially migrated one if an earlier migration of the batch succeeded; each migration is its own transaction).
- The build or upload fails: the job fails, and the schema is already migrated. Migrations must therefore stay backward-compatible with the running code (expand, then contract), which is the usual rule for "migrate, then deploy".
- The smoke test fails: the job fails, and the run is not "success". **On production, the new deployment is already live** (the domain moves at the end of `vercel deploy --prod`), so a human rolls back (below).

**Concurrency.**

- `deploy-production` has its own job-level group `deploy-production` with `cancel-in-progress: false`. Two production deployments (migrations included) never run at the same time, and a running one is never cancelled. If several runs queue up, GitHub keeps only the newest pending one. The skipped middle commit is never deployed on its own, but the newest one contains it, and the deployments stay in commit order. This also respects Vercel Hobby's one concurrent build.
- `deploy-preview` inherits the workflow group `ci-<ref>` (one per pull request; a new push cancels the old run, including a deployment in progress). Cancelling during `migrate deploy` rolls back the migration that was running (the connection closes, the transaction aborts).

**The shared `preview` Neon branch (known risk).** Every pull request migrates the same `preview` branch.

- Two open pull requests that each add a migration both apply to `preview`. The second one then sees a migration that is not in its own `prisma/migrations` folder. `prisma migrate deploy` ignores it, but the schema now differs from that pull request's code, and two migrations that touch the same objects can conflict or fail.
- A migration from a pull request that is closed without merging stays applied on `preview`.
- Two deploy jobs running at once both try `migrate deploy`. Prisma's advisory lock makes the second one wait (it fails after Prisma's lock timeout).
- Mitigations: `preview` holds test data only, and pull requests that add migrations are merged one at a time. If `preview` drifts, reset it from `main` in the Neon console ("Reset from parent"), then re-run the deployment. Per-PR Neon branches would remove the risk but exceed the Free plan's 10 branches (audit F-33). Revisit if the project ever has parallel schema work.

**Rollback.**

- Application: Vercel dashboard → Deployments → the previous production deployment → **Promote** (Instant Rollback; on Hobby, to the previous production deployment). The domain moves at once, with no rebuild. Alternatively, `vercel promote <deployment-url>` or `vercel rollback` with a personal login. After a rollback, Vercel stops assigning the production domain to new production deployments until a deployment is promoted again (dashboard or `vercel promote`). Until then, the domain smoke test of the next `deploy-production` fails with a commit mismatch, which makes the state visible.
- Workflow or code: a revert pull request. It goes through the same checks and deploys normally.
- Database: migrations are never rolled back automatically. A faulty migration is fixed by a new, forward migration. Neon's point-in-time restore (branch from a past timestamp) is the last resort.

### Deferred (not in this workflow)

- OWASP ZAP, Lighthouse CI, axe, visual screenshot tests and release-please: Lot 5 or later (audit A9, F-32).
- E2E tests against preview deployments (audit A9, F-33). The bypass header already used by the smoke test makes them possible.
- A custom domain: decided before Lot 1. `PRODUCTION_URL` then changes, and nothing in the workflow does.
- Staged production deployments (`vercel deploy --prod --skip-domain`, smoke test, then `vercel promote`), so that a failed smoke test never reaches the production domain. Worth doing once there are real users. Today the cost of a short outage is low and a manual Promote fixes it.

## Consequences

### Positive

- Every pull request is formatted, linted, type-checked, unit-tested, integration-tested against the production role model, built, tested end to end in a browser, and scanned for secrets before it can merge.
- A moved tag or a compromised release of an action cannot change what runs. Fork pull requests cannot reach a secret or a write token, and none exists in this workflow anyway.
- A silently skipped integration suite fails CI instead of passing.
- The bootstrap script and the migrations run from scratch on every pull request, so CI catches a migration that only works on an already migrated database.
- The pipeline is the same on every run: pinned actions, pinned Node and pnpm, frozen lockfile, a verified gitleaks binary, no state carried between runs except a pnpm store that is checked against the lockfile.
- Deployments follow spec §14.2's order (migrate → deploy → smoke) and start only after the checks of the same commit have passed. Nothing reaches Vercel through another path.
- The migrator's credentials exist only in two GitHub environment secrets, and production's only on `main`. Vercel holds only the least-privilege runtime role.
- Each deployment proves, from outside, that it serves the exact commit, from `fra1`, with a working database connection as `hessabi_app`.
- What is deployed is exactly what CI built from the lockfile, with the same Node version. Vercel does not resolve or install anything again.

### Negative

- SHA pins have to be updated by hand or through Dependabot pull requests. The `# vX.Y.Z` comments can drift from the SHA if someone edits one without the other; Dependabot updates both.
- `postgres:18` follows PostgreSQL 18 minor releases (as Neon does), so the image is not byte-identical between runs. Pinning it by digest would freeze it, but Dependabot does not update service images in workflows, so it would go stale silently.
- `psql` is the client preinstalled on the runner, whose major version may be older than 18. `ci-bootstrap.sql` is plain DDL, which any recent client sends unchanged.
- Each job installs dependencies separately (about a minute each), and `e2e` installs Chromium with its system packages on every run. This is acceptable on a public repository, where GitHub-hosted minutes are free.
- Editing a pull request's description also re-runs the whole pipeline, a side effect of the `edited` trigger.
- The title regex limits the summary to 72 characters, not the whole title. Titles are short in practice, and the squash commit adds ` (#N)` anyway.
- With `cancel-in-progress: false`, GitHub still keeps only one _pending_ run per group: if three pushes reach `main` in quick succession, the middle run can be replaced before it starts. Part 2 accepts this for deployments: `deploy-production` has its own group, deployments stay serialized and in order, and the newest commit contains the skipped one.
- A failed production smoke test leaves the new deployment live until someone promotes the previous one (manual rollback; staged deployments are deferred above).
- Migrations run before the new code is live, so every migration must work with the code that is still running (expand, then contract).
- The shared `preview` Neon branch can drift between pull requests (see "The shared `preview` Neon branch"). It is reset by hand.
- Vercel's own build features (Git integration comments, automatic previews per push, build cache on Vercel) are not used, and the Vercel CLI and its dependencies (about 370 lockfile entries, including `esbuild`) are added to the install of every job.
- The build runs on the GitHub runner after `vercel pull`, in a job that holds `VERCEL_TOKEN`. A malicious build-time dependency could read the token from the `vercel build` process. Mitigations: the frozen lockfile, the 7-day release-age rule, Dependabot, and a token whose scope is limited to this Hobby account and which expires after one year.
- Deployment jobs need the Vercel token to remain valid: an expired token fails every deployment (the human rotates it, T22).

## Alternatives considered

- **`pull_request_target`:** gives fork pull requests the base repository's token and secrets. Not needed, because no job needs a secret. Rejected for the "pwn request" risk.
- **`gitleaks/gitleaks-action`:** third-party code that runs with the job's token and needs a license key for organisation accounts. The binary alone does the job. Rejected.
- **Pinning actions by tag (`@v7`) or by branch:** tags and branches can move. Rejected (spec §11.1).
- **A single job running `pnpm verify` and everything else:** simpler, but one required check for everything, sequential and slower, and a failure is harder to locate. Rejected.
- **A `needs:` chain** (`verify` → `integration` → `e2e`): saves minutes when `verify` fails, but delays feedback and makes later checks look "skipped". Rejected: minutes are free on a public repository.
- **Pointing Playwright's `webServer.url` at a route that needs no database:** simpler, but the E2E test would no longer prove that the app reaches its database as `hessabi_app`. Rejected (T14 follow-up).
- **Turborepo remote caching (Vercel):** faster, but needs a token in CI and can hide an undeclared input. Reconsider when the build gets slow.
- **A reusable workflow or composite action for the shared steps:** less repetition, one more indirection to review. Deferred until a third consumer exists.
- **`jq` to read the Vitest report:** preinstalled on the runner, but Node is guaranteed by the setup itself and was rehearsed locally. Node chosen.
- **A Windows runner in the matrix:** the developer works on Windows, but every check runs on Linux in production-like conditions. The Windows fresh-clone check (EC-02) is done by hand in the closure task. Not now.
- **Vercel's Git integration** (automatic deployments on push): no ordering with migrations or CI, and a parallel deployment path (audit F-08). Rejected.
- **Migrations in the Vercel build command:** keeps a single tool, but puts the migrator in Vercel and migrates even when CI fails. Rejected (spec §11.5).
- **`amondnet/vercel-action` or another deployment action:** third-party code holding the token, for three CLI commands. Rejected.
- **`vercel deploy` without `--prebuilt`** (Vercel builds remotely from uploaded sources): the build would then run on Vercel's infrastructure with Vercel's install, not with the exact tree CI tested. It would also queue behind Hobby's single build slot. Rejected.
- **The CLI through `pnpm dlx vercel@…` or `npx vercel`:** resolved at run time, outside the lockfile and the release-age rule. Rejected in favour of a pinned devDependency.
- **A separate `deploy.yml` workflow** triggered by `workflow_run` after CI: separates concerns, but `workflow_run` runs with the default branch's workflow file and secrets, which is a classic privilege-escalation path. It is also harder to tie to the exact commit. Rejected: one workflow with `needs:`.
- **One Neon branch per pull request:** removes the shared-branch risk, but exceeds the Free plan's 10 branches (audit F-33). Rejected for now.
- **Smoke-testing with `curl` and `jq` in bash:** no extra file, but harder to retry, assert and test locally. Rejected for a dependency-free Node script.

## References

- Specification (private): §11.1 (threats: dependency compromise, secret leak), §11.5 (migrator used only by CI), §14 (CI/CD pipeline and "no merge without green checks"), §14.2 (post-merge order: migrate, deploy, smoke test).
- Audit (private): A3 (deploy from GitHub Actions with the Vercel CLI), A4 and F-07 (region `fra1`), F-08 (deployment order, migrator outside Vercel), F-28 (no secret at build time), F-33 (deployment protection bypass, shared `preview` branch), A9 and F-32 (deferred tools), F-24 and F-53 (CI database parity).
- ADR-0003 (toolchain pins, `--frozen-lockfile`), ADR-0004 (roles, `ci-bootstrap.sql`, migrations), ADR-0008 (bootstrap password handling).
- GitHub, security hardening for GitHub Actions: https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions (checked 2026-12-02)
- GitHub, workflow syntax (`permissions`, `concurrency`, `defaults.run.shell`): https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions
- GitHub Security Lab, preventing pwn requests: https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/
- CVE-2025-30066 (`tj-actions/changed-files`): https://nvd.nist.gov/vuln/detail/CVE-2025-30066
- gitleaks 8.30.1 release: https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1 (checked 2026-12-02)
- pnpm/action-setup: https://github.com/pnpm/action-setup
- Playwright on CI: https://playwright.dev/docs/ci
- Vercel, using GitHub Actions with the Vercel CLI (`vercel pull`, `vercel build`, `vercel deploy --prebuilt`): https://vercel.com/guides/how-can-i-use-github-actions-with-vercel
- Vercel, project configuration (`regions`, `git.deploymentEnabled`): https://vercel.com/docs/project-configuration
- Vercel, Protection Bypass for Automation: https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation
- Vercel, Instant Rollback and promoting a deployment: https://vercel.com/docs/instant-rollback
- Prisma, `migrate deploy` (advisory locking, production use): https://www.prisma.io/docs/orm/prisma-migrate/workflows/development-and-production
- GitHub, deployment environments and environment secrets: https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-deployments/managing-environments-for-deployment

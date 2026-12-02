# ADR-0005: CI/CD with GitHub Actions and the Vercel CLI

- Status: Proposed
- Date: 2026-12-02

> Part 1 (this version) records the continuous-integration workflow `.github/workflows/ci.yml`. Part 2, the deployment jobs (Vercel CLI, region `fra1`, migrations before deployment, smoke test, GitHub environments), is added in the deployment task, and the status becomes Accepted then.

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

- **Least privilege.** The workflow sets `permissions: contents: read`, and no job widens it. No job uses a secret or an environment.
- **`persist-credentials: false`** on every checkout. The token is not left in `.git/config`, where a later step (a dependency script, a test) could read it.
- **No `${{ github.event.* }}` inside `run:`.** The only use is `TITLE: ${{ github.event.pull_request.title }}` in the `env:` of the `pr-title` step. The script reads `"${TITLE}"`, a quoted shell variable, and matches it with `[[ … =~ … ]]`, which never evaluates it. Other expressions in `run:` blocks are not used either; runner paths come from `$RUNNER_TEMP` and `$GITHUB_ENV`.
- **gitleaks without a third-party action.** The job downloads `gitleaks_8.30.1_linux_x64.tar.gz` and `gitleaks_8.30.1_checksums.txt` from the official release (`github.com/gitleaks/gitleaks/releases`) and checks the tarball twice: against the checksums file (`sha256sum --check --ignore-missing --strict`), and against the SHA-256 pinned in the workflow (`551f6fc8…f2470eb`, equal to the checksums file and to GitHub's asset digest on 2026-12-02). The pinned hash catches a replaced release asset, which the checksums file alone, published next to it, cannot. The scan uses `fetch-depth: 0` (every commit), the repository's `.gitleaks.toml` (default rules, no allowlist) and `--redact` (a finding never reaches the public log).
- **Concurrency:** `group: ci-${{ github.ref }}`, `cancel-in-progress` only for pull requests. A new push to a pull request cancels the superseded run. Runs on `main` are never cancelled while they run.
- **Timeouts** on every job (table above), well below GitHub's 6-hour default, so a hung server or browser cannot burn minutes or block a merge for hours.

### Deferred (not in this workflow)

- OWASP ZAP, Lighthouse CI, axe, visual screenshot tests and release-please: Lot 5 or later (audit A9, F-32).
- E2E tests against preview deployments (audit A9).
- Deployment jobs, GitHub environments and their secrets: part 2 of this ADR.

## Consequences

### Positive

- Every pull request is formatted, linted, type-checked, unit-tested, integration-tested against the production role model, built, tested end to end in a browser, and scanned for secrets before it can merge.
- A moved tag or a compromised release of an action cannot change what runs. Fork pull requests cannot reach a secret or a write token, and none exists in this workflow anyway.
- A silently skipped integration suite fails CI instead of passing.
- The bootstrap script and the migrations run from scratch on every pull request, so CI catches a migration that only works on an already migrated database.
- The pipeline is the same on every run: pinned actions, pinned Node and pnpm, frozen lockfile, a verified gitleaks binary, no state carried between runs except a pnpm store that is checked against the lockfile.

### Negative

- SHA pins have to be updated by hand or through Dependabot pull requests. The `# vX.Y.Z` comments can drift from the SHA if someone edits one without the other; Dependabot updates both.
- `postgres:18` follows PostgreSQL 18 minor releases (as Neon does), so the image is not byte-identical between runs. Pinning it by digest would freeze it, but Dependabot does not update service images in workflows, so it would go stale silently.
- `psql` is the client preinstalled on the runner, whose major version may be older than 18. `ci-bootstrap.sql` is plain DDL, which any recent client sends unchanged.
- Each job installs dependencies separately (about a minute each), and `e2e` installs Chromium with its system packages on every run. This is acceptable on a public repository, where GitHub-hosted minutes are free.
- Editing a pull request's description also re-runs the whole pipeline, a side effect of the `edited` trigger.
- The title regex limits the summary to 72 characters, not the whole title. Titles are short in practice, and the squash commit adds ` (#N)` anyway.
- With `cancel-in-progress: false`, GitHub still keeps only one _pending_ run per group: if three pushes reach `main` in quick succession, the middle run can be replaced before it starts. Part 2 must decide whether deployments need a separate concurrency group.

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

## References

- Specification (private): §11.1 (threats: dependency compromise, secret leak), §14 (CI/CD pipeline and "no merge without green checks").
- Audit (private): A3 (deploy from GitHub Actions with the Vercel CLI), A9 and F-32 (deferred tools), F-24 and F-53 (CI database parity).
- ADR-0003 (toolchain pins, `--frozen-lockfile`), ADR-0004 (roles, `ci-bootstrap.sql`, migrations), ADR-0008 (bootstrap password handling).
- GitHub, security hardening for GitHub Actions: https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions (checked 2026-12-02)
- GitHub, workflow syntax (`permissions`, `concurrency`, `defaults.run.shell`): https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions
- GitHub Security Lab, preventing pwn requests: https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/
- CVE-2025-30066 (`tj-actions/changed-files`): https://nvd.nist.gov/vuln/detail/CVE-2025-30066
- gitleaks 8.30.1 release: https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1 (checked 2026-12-02)
- pnpm/action-setup: https://github.com/pnpm/action-setup
- Playwright on CI: https://playwright.dev/docs/ci

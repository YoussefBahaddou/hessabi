# Contributing

Hessabi is developed in short sessions, by one maintainer with AI-assisted tools. These conventions keep the history readable and the security rules enforced. Set up the project with the steps in the [README](README.md) first.

## PowerShell rules

Commands for the developer's Windows machine are written for PowerShell 7.

- One command per line. No `&&`, `||`, ternary operators or `??` on the command line. (`&&` is fine inside `package.json` scripts, which pnpm runs through `cmd.exe` or `sh`.)
- No bash syntax: use `$env:NAME = "value"`, `Remove-Item -Recurse -Force`, `Copy-Item -Recurse` and `New-Item -ItemType Directory -Force`.
- After a critical native command, check its exit code: `if ($LASTEXITCODE -ne 0) { throw "<step> failed" }`.
- Quote paths that contain spaces or accents, and use `-LiteralPath` for file names with special characters.
- The `pnpm.ps1` shim drops `--`. Use `pnpm --filter <package> exec <bin> <flags>` instead of `pnpm run <script> -- <flags>`.
- Never assign to PowerShell automatic variables such as `$home`, `$host`, `$input`, `$args` or `$error`.
- pnpm only: never npm, Yarn or Corepack for the project's packages. Add a dependency with `--save-exact` and a full version (`name@x.y.z`), choosing the newest patch that is at least 7 days old.
- Supply-chain settings live in `pnpm-workspace.yaml`, never in `.npmrc`. Each dependency build script is approved or denied by name in `allowBuilds`.
- Keep `pnpm-lock.yaml` committed. CI installs with `--frozen-lockfile`.

## Conventional Commits

Every commit message, and every pull request title, follows:

```text
<type>(<scope>): <imperative summary>
```

- Lower case, at most 72 characters, imperative mood. Example: `feat(web): add health endpoint with database check`.
- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- Scopes: `repo`, `config`, `core`, `db`, `infra`, `ui`, `web`, `i18n`, `ci`, `deploy`, `deps`, `docs`, `security`.
- The squash merge uses the pull request title as the commit message. The `pr-title` check of CI enforces the types and the length.

## Branches and pull requests

`main` is the production branch. It is protected by a repository ruleset: every change arrives through a pull request, merged by squash, with the required checks `verify`, `integration`, `e2e`, `gitleaks` and `pr-title` green. Direct pushes, force pushes and deletion of `main` are refused.

Work on one branch per task, named `t<n>-<short-slug>` (for example `t19-ci-pipeline`). Run `pnpm verify` before you push. Then, from PowerShell:

```powershell
git switch -c t<n>-<short-slug>
git status
git add <explicit paths>
git commit -m "<type>(<scope>): <imperative summary>"
git push -u origin t<n>-<short-slug>
gh pr create --base main
gh pr checks <pr-number> --watch --fail-fast
gh pr merge <pr-number> --squash --delete-branch
git switch main
git pull --ff-only
```

Stage explicit paths, and review `git status` before every commit. Never use `git add -A` or `git add .` without reviewing what they stage, and never use `git add -f`. Never rewrite published history, and never force-push `main`. Fill in the pull request template, including its checklist.

## Architecture decisions (ADRs)

Every structural decision gets an Architecture Decision Record in [`docs/adr/`](docs/adr/README.md). This covers a tool or library choice, a layer rule, a data or security design and the deployment model.

- File name: `docs/adr/NNNN-kebab-title.md`, with a four-digit number that is never reused. Start from `docs/adr/template.md`, and add the record to the index in `docs/adr/README.md`.
- Sections, in order: Title, Status, Date, Context, Decision, Consequences (positive and negative), Alternatives considered, References.
- Status: `Proposed`, `Accepted`, `Rejected` or `Superseded by ADR-XXXX`.
- An accepted ADR is never rewritten. The only edits allowed are a status change to `Superseded by ADR-XXXX` and fixes of typos or broken links. A change of mind is a new ADR that supersedes the old one.
- Merge the ADR in the same pull request as the change it justifies, or earlier.
- An ADR restates every fact it relies on, so that a reader can follow it without any private document. It never contains personal data or secrets.

## Secrets and `.env` files

- Never commit a `.env*` file, with one exception: `apps/web/.env.example` and `packages/db/.env.example`, which hold fake placeholder values only.
- Never log, print or paste a secret value. [`docs/environment.md`](docs/environment.md) lists every variable and where its value lives.
- Lefthook installs the Git hooks when `pnpm install` runs. Its gitleaks pre-commit hook blocks a commit that contains a secret. Do not bypass it with `--no-verify`.
- If a secret is committed or published, rotate it first. Rewriting Git history does not un-publish a value; the [runbook](docs/runbook.md#rotate-a-secret) describes the rotation.

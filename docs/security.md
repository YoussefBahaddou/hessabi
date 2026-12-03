# Security

Hessabi holds personal financial records, so the rules below apply from the first commit. Each control is stated as it stands after Step 1.

## Controls in place after Step 1

1. **No secret in Git.** Only `.env.example` files are tracked, with placeholder values. Every other `.env*` file is git-ignored. A gitleaks pre-commit hook (lefthook) scans each commit, and the CI `gitleaks` job scans the full history.
2. **AI-assisted sessions never handle secret values.** The working rules in `CLAUDE.md` forbid reading, printing or pasting the contents of `.env*` files or any secret. When a step needs a secret, the project owner performs it.
3. **Local environment files.** `apps/web/.env.local` (runtime role, `dev` branch) and `packages/db/.env` (migrator role, `dev` branch) are git-ignored. The development machine never holds production credentials.
4. **Role separation.** The owner role `hessabi_migrator` runs migrations, and it is used only by CI (GitHub environments `preview` and `production`) and locally against the `dev` branch. It is never stored in Vercel. The runtime role `hessabi_app` is not a member of `neon_superuser`, and the bootstrap script refuses to finish if it has `SUPERUSER`, `BYPASSRLS`, `CREATEROLE`, `CREATEDB` or `REPLICATION`, or is a member of any role ([ADR-0004](adr/0004-database-neon-roles-prisma-migrations.md)).
5. **Hardened GitHub Actions.** Every action is pinned to a full 40-character commit SHA, and Dependabot proposes updates. The workflow default is `permissions: contents: read`. Checkouts do not persist credentials. No `${{ github.event.* }}` value is interpolated into a `run:` script. The workflow uses `pull_request`, never `pull_request_target`. Deployment secrets exist only in the `preview` and `production` environments, and `production` accepts only `main` ([ADR-0005](adr/0005-ci-cd-github-actions-and-vercel.md)).
6. **Supply chain.** The lockfile is committed, and CI installs with `--frozen-lockfile`. `minimumReleaseAge` is 10080 minutes (7 days), so a release must be a week old before it is installed. `strictDepBuilds` is on, and dependency build scripts are denied by default in `allowBuilds`, with explicit entries. Dependabot uses a 7-day cooldown, and CodeQL runs with its default setup ([ADR-0003](adr/0003-monorepo-and-toolchain.md)).
7. **Secret scanning.** The gitleaks check runs at commit time and in CI. GitHub secret scanning and push protection are part of the T18 repository setup; the Step 1 closure check (EC-10) confirms their state.
8. **No secret at build time.** Server environment variables are validated lazily, at runtime, so `next build` works without database or e-mail credentials.
9. **Endpoints that act are off by default.** `POST /api/internal/email-poc` answers 404 unless `EMAIL_POC_ENABLED` is exactly `true`. When it is enabled, it requires a bearer secret, compared in constant time on SHA-256 digests, and it sends one fixed message to a fixed recipient. It was switched off in production after the proof of concept ([ADR-0007](adr/0007-email-mailer-port-and-gmail-smtp.md)).
10. **Baseline response headers.** Every page sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Content-Security-Policy: frame-ancestors 'none'`, `Permissions-Policy` (camera, microphone and geolocation disabled) and `Cross-Origin-Opener-Policy: same-origin`. The `X-Powered-By` header is disabled. The full nonce-based Content Security Policy is planned for Lot 5.
11. **Local-only files stay local.** Planning and specification documents are git-ignored and are never committed.

**Database access.** The runtime role can read `app_meta` and cannot create tables. Default privileges for future tables grant the runtime role `SELECT`, `INSERT`, `UPDATE` and `DELETE`, so each append-only table must revoke `UPDATE`, `DELETE` and `TRUNCATE` in its own migration ([ADR-0004](adr/0004-database-neon-roles-prisma-migrations.md)). PostgreSQL stores the runtime password hashed (SCRAM-SHA-256). Neon receives the password in plaintext over TLS, as its control plane requires ([ADR-0008](adr/0008-plaintext-app-role-password-on-neon.md)).

## Secret inventory and rotation

Rotation is done by the project owner, never by an AI session. Vercel variables apply only to new deployments, so redeploy after each change (see [runbook.md](runbook.md#rotate-a-secret)).

| Secret                            | Where it lives                                                                    | How to rotate                                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` (runtime role)     | `apps/web/.env.local` (dev branch); Vercel Production and Preview, Sensitive      | Generate a new `APP_ROLE_PASSWORD`, re-run `bootstrap-app-role` on the branch, update the Vercel variable, redeploy |
| `MIGRATOR_DATABASE_URL`           | `packages/db/.env` (dev branch); GitHub environments `preview` and `production`   | Reset the `hessabi_migrator` password in the Neon console, update the GitHub environment secret                     |
| `APP_ROLE_PASSWORD`               | Typed in the owner's terminal only; CI generates a new one on every run           | Generate a new 64-character lowercase hex value, re-run the bootstrap script, update `DATABASE_URL`                 |
| `GMAIL_SMTP_APP_PASSWORD`         | Vercel Production, Sensitive                                                      | Revoke and re-create the app password in the Google account, update Vercel, redeploy                                |
| `EMAIL_POC_SECRET`                | Deleted from Vercel after the proof of concept (endpoint disabled)                | Not in use. If the endpoint is ever re-enabled, set a new random value in Vercel Production, then redeploy          |
| `VERCEL_TOKEN`                    | GitHub environments `preview` and `production`                                    | Revoke and re-create the token in Vercel, update both GitHub environments                                           |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | GitHub environments `preview` and `production`; Vercel also injects it at runtime | Regenerate it in the Vercel project settings, update both GitHub environments                                       |

The `TEST_*` database URLs used by integration tests are throwaway values that CI creates on every run. They are not secrets.

If a secret leaks, rotate it first, then clean up. Rewriting Git history does not remove a value that has been published.

## Reporting

To report a vulnerability, follow the policy in [SECURITY.md](../SECURITY.md).

## Planned

- **Lot 1: authentication.** Passkeys (Better Auth), TOTP and recovery codes, sessions and invitation-only accounts.
- **Lot 2: append-only history.** Triggers, privileges and row-level security that protect the event log, and a hash chain in which each event contains the hash of the previous one.
- **Lot 5: hardening.** A full nonce-based Content Security Policy, OWASP ZAP scans and a review of the remaining controls.

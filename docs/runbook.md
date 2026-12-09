# Runbook

Operational procedures for the production deployment on Vercel and the Neon database. The architecture is described in [architecture.md](architecture.md), and the controls in [security.md](security.md).

## Deploy

1. Open a pull request, and merge it with a squash merge once every required check is green.
2. The push to `main` starts the `CI` workflow. Its `deploy-production` job runs only after `verify`, `integration`, `e2e` and `gitleaks` pass on the same commit.
3. `deploy-production` runs, in this order: database migrations as `hessabi_migrator` (direct URL), `vercel pull` for the production environment, `vercel build --prod`, `vercel deploy --prebuilt --prod`, then the smoke test of the deployment URL and of the production domain. The smoke test passes only when `/api/health` answers `status: ok`, `database: ok`, `region: fra1` and the merged commit SHA.
4. Each pull request in this repository also gets a preview deployment from the job `deploy-preview`, against the shared `preview` database branch.

Watch a run from PowerShell:

```powershell
gh run list --workflow ci.yml --branch main --limit 1
gh run watch <run-id> --exit-status
```

If a migration fails, nothing is built or deployed, and the previous deployment keeps serving. If the smoke test fails, the new deployment is already live on the production domain: follow [Roll back](#roll-back).

## Roll back

Application (no rebuild, the domain moves at once):

1. Open the Vercel dashboard, then the project `hessabi`, then **Deployments**.
2. Open the previous production deployment and choose **Promote**.

Alternatively, from PowerShell with a personal Vercel login: `pnpm exec vercel promote <deployment-url>`.

After a rollback, Vercel does not assign the production domain to new production deployments until a deployment is promoted again. Until then, the smoke test of the next `deploy-production` run fails with a commit mismatch. This is expected: promote the intended deployment, then re-run the production deployment.

Database: migrations are never rolled back automatically. A faulty migration is fixed by a new, forward migration. For the last resort, see [Neon restore](#neon-restore).

Workflow or code: open a revert pull request. It goes through the same checks and deploys normally.

## Re-run production deploy

Use this after a change of a production variable (Vercel variables apply only to new deployments), or to retry a failed deployment on the current `main` commit:

```powershell
gh workflow run ci.yml --ref main
```

Wait about 10 seconds so that the run is registered, then watch the newest run:

```powershell
$runId = gh run list --workflow ci.yml --branch main --limit 1 --json databaseId --jq ".[0].databaseId"
gh run watch $runId --exit-status
```

Check that the `smoke PASS` lines of the run show the expected commit. Running `gh run list` before the new run is registered returns the previous run.

## Rotate a secret

The project owner generates and stores every new secret. An AI-assisted session never sees the value. The table of secrets, with where each one lives, is in [security.md](security.md#secret-inventory-and-rotation).

1. Generate the new value, and store it in the password manager.
2. Update it where it lives: the Vercel variable (Production or Preview, type Secret), or the GitHub environment secret (`preview` or `production`).
3. Start a new deployment, because Vercel variables apply only to new deployments. For production, use [Re-run production deploy](#re-run-production-deploy). For a preview, push a new commit to the pull request.
4. Check that the run's smoke test passes.
5. Revoke the old value at its provider (Google for the Gmail app password, Vercel for the token, Neon for a role password), then delete the old copy from the password manager.

For the runtime database role, the new value is applied by re-running the role bootstrap script on the branch, then the Vercel variable `DATABASE_URL` is updated and redeployed.

## Neon restore

The Neon Free plan keeps a 6-hour restore window. Restore is the last resort: first check whether a new, forward migration or a revert deployment fixes the problem.

1. Open the Neon console, select the project `hessabi`, then the affected branch (`main`, `preview` or `dev`).
2. Choose **Restore**, then pick a point in time inside the window. Neon restores the branch to that point.

For the shared `preview` branch, the usual fix is to reset it from `main` with **Reset from parent** in the Neon console, then re-run the preview deployment ([ADR-0005](adr/0005-ci-cd-github-actions-and-vercel.md)).

## Integrity failure

TODO (Lot 4): procedure for a detected break in the hash chain of the event log, to be written with the monthly statement that anchors the latest hash.

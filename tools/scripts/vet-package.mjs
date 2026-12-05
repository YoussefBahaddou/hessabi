// Dependency vet tool (ADR-0009). Node built-ins and fetch only, no dependency. Run from anywhere:
//   node tools/scripts/vet-package.mjs <name>@<exact-version> [<name>@<exact-version> ...]
//   node tools/scripts/vet-package.mjs --diff <git-ref>
//
// Checks each version against the npm registry (existence, deprecation, age, trust downgrade as
// pnpm computes it, publisher change, install scripts, license, repository, package age), OSV
// (vulnerabilities and malicious-package reports) and the npm downloads API. Prints one Markdown
// table row per package, then `vet PASS|WARN|FAIL (<n> packages)`.
// Exit codes: 0 PASS or WARN, 1 FAIL, 2 usage error or network failure (never a silent PASS).
// Policy inputs: .github/dependency-review-config.yml (licenses) and pnpm-workspace.yaml
// (trustPolicyExclude). Rules: lib/vet-rules.mjs; orchestration: lib/vet-run.mjs.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runVet } from './lib/vet-run.mjs';

const root = join(import.meta.dirname, '..', '..');

function gitShow(ref, path) {
  // Fail fast on an unknown ref (exit 2), then read the file; a missing file means "no lockfile".
  execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {
    cwd: root,
    stdio: 'pipe',
  });
  try {
    return execFileSync('git', ['show', `${ref}:${path}`], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

process.exitCode = await runVet(process.argv.slice(2), {
  readText: (path) => readFileSync(join(root, path), 'utf8'),
  gitShow,
  fetchImpl: fetch,
  now: new Date(),
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
});

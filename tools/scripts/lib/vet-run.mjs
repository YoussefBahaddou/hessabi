// Orchestration of the dependency vet tool (ADR-0009): argument parsing, registry, OSV and
// downloads requests, and output. Every side effect (fetch, files, git, clock, output) is
// injected, so tests run it on fixtures without the network. A network failure is exit code 2,
// never a silent PASS.
import {
  buildOsvQueries,
  encodePackageName,
  evaluatePackage,
  exitCodeFor,
  formatRow,
  overallStatus,
  parseSpec,
  readLicensePolicy,
  readOsvResults,
  readTrustExcludes,
  TABLE_HEADER,
  validateTrustExclude,
} from './vet-rules.mjs';
import { diffLockfiles } from './lockfile-diff.mjs';

export const REGISTRY = 'https://registry.npmjs.org';
export const OSV_BATCH = 'https://api.osv.dev/v1/querybatch';
export const DOWNLOADS = 'https://api.npmjs.org/downloads/point/last-week';
const OSV_BATCH_LIMIT = 1000;

export const USAGE = [
  'Usage:',
  '  node tools/scripts/vet-package.mjs <name>@<exact-version> [<name>@<exact-version> ...]',
  '  node tools/scripts/vet-package.mjs --diff <git-ref>',
  'Exit codes: 0 PASS or WARN, 1 FAIL, 2 usage error or network failure.',
].join('\n');

export class UsageError extends Error {}
export class NetworkError extends Error {}

/**
 * fetch + JSON with a timeout and one retry on a network error, HTTP 429 or 5xx.
 * `allow404` turns a 404 into `{ status: 404, json: null }`; any other non-2xx is a NetworkError.
 */
export async function fetchJson(url, options = {}) {
  const {
    method = 'GET',
    body,
    allow404 = false,
    fetchImpl = fetch,
    timeoutMs = 15000,
    retries = 1,
  } = options;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      lastError = new NetworkError(`${method} ${url} failed: ${error?.message ?? error}`);
      continue;
    }
    if (response.status === 404 && allow404) return { status: 404, json: null };
    if (response.status === 429 || response.status >= 500) {
      lastError = new NetworkError(`${method} ${url} answered HTTP ${response.status}`);
      continue;
    }
    if (!response.ok) throw new NetworkError(`${method} ${url} answered HTTP ${response.status}`);
    try {
      return { status: response.status, json: await response.json() };
    } catch (error) {
      throw new NetworkError(`${method} ${url} returned invalid JSON: ${error?.message ?? error}`);
    }
  }
  throw lastError;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Packuments, OSV ids and weekly downloads for the given packages. */
export async function collectMetadata(
  packages,
  { fetchImpl = fetch, timeoutMs, concurrency = 6 } = {},
) {
  const options = { fetchImpl, timeoutMs };
  const names = [...new Set(packages.map((p) => p.name))];

  const packuments = new Map();
  const downloads = new Map();
  await mapLimit(names, concurrency, async (name) => {
    const registry = await fetchJson(`${REGISTRY}/${encodePackageName(name)}`, {
      ...options,
      allow404: true,
    });
    packuments.set(name, registry.json);
    const stats = await fetchJson(`${DOWNLOADS}/${encodePackageName(name)}`, {
      ...options,
      allow404: true,
    });
    // An unknown package answers 404: that is 0 downloads, not a network failure.
    downloads.set(name, stats.status === 404 ? 0 : Number(stats.json?.downloads ?? 0));
  });

  const vulns = new Map();
  for (let i = 0; i < packages.length; i += OSV_BATCH_LIMIT) {
    const chunk = packages.slice(i, i + OSV_BATCH_LIMIT);
    const { json } = await fetchJson(OSV_BATCH, {
      ...options,
      method: 'POST',
      body: buildOsvQueries(chunk),
    });
    let ids;
    try {
      ids = readOsvResults(json, chunk.length);
    } catch (error) {
      throw new NetworkError(error.message);
    }
    chunk.forEach((p, j) => vulns.set(`${p.name}@${p.version}`, ids[j]));
  }
  return { packuments, vulns, downloads };
}

export function parseArgs(argv) {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    throw new UsageError('no package given');
  }
  if (argv[0] === '--diff') {
    if (argv.length !== 2 || argv[1].startsWith('-'))
      throw new UsageError('--diff takes exactly one git ref');
    return { mode: 'diff', ref: argv[1] };
  }
  const packages = argv.map((arg) => {
    if (arg.startsWith('-')) throw new UsageError(`unknown option ${arg}`);
    const spec = parseSpec(arg);
    if (!spec) throw new UsageError(`${arg} is not <name>@<exact-version>`);
    return spec;
  });
  return { mode: 'packages', packages };
}

/**
 * Runs the tool and returns its exit code. `deps`:
 * - `readText(relativePath)`: a repository file (UTF-8);
 * - `gitShow(ref, path)`: file content at a git ref, or null when the file does not exist there;
 *   throws when the ref is unknown;
 * - `fetchImpl`, `now`, `out(line)`, `err(line)`.
 */
export async function runVet(argv, deps) {
  const { readText, gitShow, fetchImpl, now, out, err, timeoutMs } = deps;
  let packages;
  let policy;
  try {
    const args = parseArgs(argv);
    const workspace = readText('pnpm-workspace.yaml');
    const trustExcludes = readTrustExcludes(workspace);
    const invalid = trustExcludes.map(validateTrustExclude).filter(Boolean);
    if (invalid.length > 0)
      throw new UsageError(`invalid trustPolicyExclude entries: ${invalid.join('; ')}`);
    policy = {
      ...readLicensePolicy(readText('.github/dependency-review-config.yml')),
      trustExcludes: new Set(trustExcludes),
    };
    if (policy.allowLicenses.size === 0)
      throw new UsageError('no allow-licenses list in .github/dependency-review-config.yml');

    if (args.mode === 'diff') {
      let base;
      try {
        base = gitShow(args.ref, 'pnpm-lock.yaml');
      } catch (error) {
        throw new UsageError(
          `cannot read pnpm-lock.yaml at ${args.ref}: ${error?.message ?? error}`,
        );
      }
      const changes = diffLockfiles(base, readText('pnpm-lock.yaml'));
      if (changes.length === 0) {
        out(`vet: no dependency changes against ${args.ref}`);
        return 0;
      }
      packages = changes.map(({ name, version }) => ({ name, version }));
    } else {
      packages = args.packages;
    }
  } catch (error) {
    if (error instanceof UsageError) {
      err(`vet: ${error.message}`);
      err(USAGE);
      return 2;
    }
    throw error;
  }

  // Lockfile entries that are not registry versions (git, tarball, file) cannot be vetted here.
  const registryPackages = packages.filter((p) => parseSpec(`${p.name}@${p.version}`));
  const results = packages
    .filter((p) => !registryPackages.includes(p))
    .map((p) => ({
      name: p.name,
      version: p.version,
      ageDays: null,
      provenance: false,
      trust: '?',
      license: null,
      vulnIds: [],
      installScripts: [],
      publisher: null,
      weeklyDownloads: null,
      status: 'FAIL',
      findings: [{ level: 'FAIL', check: 'source', message: 'not an exact npm registry version' }],
    }));

  let metadata;
  try {
    metadata = await collectMetadata(registryPackages, { fetchImpl, timeoutMs });
  } catch (error) {
    if (error instanceof NetworkError) {
      err(`vet: network failure: ${error.message}`);
      err('vet ERROR: nothing was vetted (exit 2). Retry when the network is available.');
      return 2;
    }
    throw error;
  }

  for (const p of registryPackages) {
    results.push(
      evaluatePackage({
        name: p.name,
        version: p.version,
        packument: metadata.packuments.get(p.name),
        vulnIds: metadata.vulns.get(`${p.name}@${p.version}`),
        weeklyDownloads: metadata.downloads.get(p.name),
        now,
        policy,
      }),
    );
  }
  results.sort((a, b) => (`${a.name}@${a.version}` < `${b.name}@${b.version}` ? -1 : 1));

  for (const line of TABLE_HEADER) out(line);
  for (const result of results) out(formatRow(result));
  const status = overallStatus(results);
  out('');
  out(`vet ${status} (${results.length} packages)`);
  return exitCodeFor(status);
}

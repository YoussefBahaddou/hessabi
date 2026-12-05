// Tests of the vet tool's orchestration (ADR-0009): exit codes, usage errors, --diff and network
// failures. `fetch` is a fake that serves fixtures: these tests never use the network.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DOWNLOADS, fetchJson, NetworkError, OSV_BATCH, REGISTRY, runVet } from './vet-run.mjs';

const NOW = new Date('2026-12-05T12:00:00Z');
const old = '2025-01-01T00:00:00.000Z';

const CONFIG = `fail-on-severity: low
license-check: true
allow-licenses:
  - MIT
allow-dependencies-licenses:
  - pkg:npm/%40img/sharp-libvips-linux-x64
`;
const WORKSPACE = `packages:
  - 'apps/*'
trustPolicy: no-downgrade
trustPolicyExclude:
  # group comment
  - 'vercel@66.6.0' # reason
`;
const lock = (entries) =>
  `lockfileVersion: '9.0'\n\npackages:\n\n${entries.map((e) => `  ${e}:\n    resolution: {integrity: sha512-${e}}\n`).join('\n')}\nsnapshots:\n`;

const PACKUMENTS = {
  'good-pkg': {
    time: { created: old, '1.0.0': old },
    versions: { '1.0.0': { license: 'MIT', repository: 'x/y', _npmUser: { name: 'a' }, dist: {} } },
  },
  'cross-spawn': {
    time: { created: old, '7.0.6': old },
    versions: { '7.0.6': { license: 'MIT', repository: 'x/y', _npmUser: { name: 'a' }, dist: {} } },
  },
};
const VULNS = { 'cross-spawn@7.0.6': ['GHSA-ghv9-86vm-4v8m'] };

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

/** Fake fetch over the fixtures. `fail` makes every call reject (network down). */
function fakeFetch({ fail = false, calls = [] } = {}) {
  return async (url, init) => {
    calls.push(url);
    if (fail) throw new TypeError('fetch failed');
    if (url === OSV_BATCH) {
      const { queries } = JSON.parse(init.body);
      return jsonResponse(200, {
        results: queries.map((q) => {
          const ids = VULNS[`${q.package.name}@${q.version}`];
          return ids ? { vulns: ids.map((id) => ({ id })) } : {};
        }),
      });
    }
    if (url.startsWith(`${DOWNLOADS}/`)) return jsonResponse(200, { downloads: 123_456 });
    const name = decodeURIComponent(url.slice(REGISTRY.length + 1));
    return PACKUMENTS[name]
      ? jsonResponse(200, PACKUMENTS[name])
      : jsonResponse(404, { error: 'Not found' });
  };
}

async function run(
  argv,
  { fetchImpl = fakeFetch(), base = lock(['good-pkg@1.0.0']), head = base } = {},
) {
  const out = [];
  const err = [];
  const files = {
    'pnpm-workspace.yaml': WORKSPACE,
    '.github/dependency-review-config.yml': CONFIG,
    'pnpm-lock.yaml': head,
  };
  const code = await runVet(argv, {
    readText: (path) => files[path],
    gitShow: (ref) => {
      if (ref !== 'origin/main') throw new Error('unknown revision');
      return base;
    },
    fetchImpl,
    now: NOW,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    timeoutMs: 1000,
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('runVet', () => {
  test('a clean package exits 0 with a PASS summary', async () => {
    const { code, out } = await run(['good-pkg@1.0.0']);
    assert.equal(code, 0);
    assert.match(out, /^\| good-pkg@1\.0\.0 \|/m);
    assert.match(out, /vet PASS \(1 packages\)$/);
  });

  test('a vulnerable package exits 1 and names the advisory', async () => {
    const { code, out } = await run(['cross-spawn@7.0.6']);
    assert.equal(code, 1);
    assert.match(out, /GHSA-ghv9-86vm-4v8m/);
    assert.match(out, /vet FAIL \(1 packages\)$/);
  });

  test('an unknown package exits 1 (registry 404 is an answer, not a network failure)', async () => {
    const { code, out } = await run(['does-not-exist@1.0.0']);
    assert.equal(code, 1);
    assert.match(out, /package not found/);
  });

  test('a network failure exits 2 and never prints a verdict', async () => {
    const { code, out, err } = await run(['good-pkg@1.0.0'], {
      fetchImpl: fakeFetch({ fail: true }),
    });
    assert.equal(code, 2);
    assert.doesNotMatch(out, /vet (PASS|WARN|FAIL)/);
    assert.match(err, /network failure/);
  });

  test('usage errors exit 2', async () => {
    for (const argv of [
      [],
      ['good-pkg'],
      ['good-pkg@^1.0.0'],
      ['--diff'],
      ['--bogus'],
      ['--diff', 'a', 'b'],
    ]) {
      const { code, err } = await run(argv);
      assert.equal(code, 2, argv.join(' '));
      assert.match(err, /Usage:/);
    }
  });

  test('--diff with no change prints the no-change line and exits 0 without network', async () => {
    const calls = [];
    const { code, out } = await run(['--diff', 'origin/main'], { fetchImpl: fakeFetch({ calls }) });
    assert.equal(code, 0);
    assert.equal(out, 'vet: no dependency changes against origin/main');
    assert.equal(calls.length, 0);
  });

  test('--diff vets only the added entries', async () => {
    const head = lock(['good-pkg@1.0.0', 'cross-spawn@7.0.6']);
    const { code, out } = await run(['--diff', 'origin/main'], { head });
    assert.equal(code, 1);
    assert.match(out, /cross-spawn@7\.0\.6/);
    assert.doesNotMatch(out, /good-pkg/);
  });

  test('--diff with an unknown ref exits 2', async () => {
    const { code, err } = await run(['--diff', 'no-such-ref']);
    assert.equal(code, 2);
    assert.match(err, /cannot read pnpm-lock.yaml at no-such-ref/);
  });

  test('an inexact trustPolicyExclude entry is refused before any request', async () => {
    const calls = [];
    const out = [];
    const err = [];
    const code = await runVet(['good-pkg@1.0.0'], {
      readText: (path) =>
        path === 'pnpm-workspace.yaml' ? "trustPolicyExclude:\n  - 'vercel'\n" : CONFIG,
      gitShow: () => null,
      fetchImpl: fakeFetch({ calls }),
      now: NOW,
      out: (l) => out.push(l),
      err: (l) => err.push(l),
    });
    assert.equal(code, 2);
    assert.equal(calls.length, 0);
    assert.match(err.join('\n'), /must be an exact name@version/);
  });
});

describe('fetchJson', () => {
  test('retries once after a network error, then succeeds', async () => {
    let attempts = 0;
    const fetchImpl = async () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('socket hang up');
      return jsonResponse(200, { ok: true });
    };
    assert.deepEqual(await fetchJson('https://example.test/x', { fetchImpl }), {
      status: 200,
      json: { ok: true },
    });
    assert.equal(attempts, 2);
  });

  test('fails with NetworkError after the retry, on 5xx, and at once on other errors', async () => {
    let attempts = 0;
    const always500 = async () => {
      attempts += 1;
      return jsonResponse(503, {});
    };
    await assert.rejects(
      fetchJson('https://example.test/x', { fetchImpl: always500 }),
      NetworkError,
    );
    assert.equal(attempts, 2);

    attempts = 0;
    const forbidden = async () => {
      attempts += 1;
      return jsonResponse(403, {});
    };
    await assert.rejects(
      fetchJson('https://example.test/x', { fetchImpl: forbidden }),
      NetworkError,
    );
    assert.equal(attempts, 1);

    const badJson = async () => ({ status: 200, ok: true, json: async () => JSON.parse('{') });
    await assert.rejects(fetchJson('https://example.test/x', { fetchImpl: badJson }), NetworkError);
  });

  test('a 404 is returned only when allowed', async () => {
    const notFound = async () => jsonResponse(404, {});
    assert.deepEqual(
      await fetchJson('https://example.test/x', { fetchImpl: notFound, allow404: true }),
      {
        status: 404,
        json: null,
      },
    );
    await assert.rejects(
      fetchJson('https://example.test/x', { fetchImpl: notFound }),
      NetworkError,
    );
  });
});

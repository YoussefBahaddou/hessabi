// Unit tests for the vet rules (ADR-0009). Fixtures only, no network: `node --test tools/scripts/lib/`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import {
  cell,
  checkTrust,
  encodePackageName,
  evaluatePackage,
  exitCodeFor,
  formatRow,
  getTrustEvidence,
  isLicenseAllowed,
  overallStatus,
  parseSpec,
  readLicense,
  readLicensePolicy,
  readOsvResults,
  readTopLevelKeys,
  readTrustExcludes,
  validateTrustExclude,
} from './vet-rules.mjs';

const root = join(import.meta.dirname, '..', '..', '..');
const configText = readFileSync(join(root, '.github', 'dependency-review-config.yml'), 'utf8');
const workspaceText = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');

// Inputs of actions/dependency-review-action at bbc44d14a204704ccc493733616cd1e93a0321ec (v5.0.1),
// read from its action.yml with `gh api` on 2026-12-05. Change this list only together with the pin.
const ACTION_INPUTS = [
  'repo-token',
  'fail-on-severity',
  'fail-on-scopes',
  'base-ref',
  'head-ref',
  'config-file',
  'allow-licenses',
  'deny-licenses',
  'allow-dependencies-licenses',
  'allow-ghsas',
  'external-repo-token',
  'license-check',
  'vulnerability-check',
  'comment-summary-in-pr',
  'deny-packages',
  'deny-groups',
  'retry-on-snapshot-warnings',
  'retry-on-snapshot-warnings-timeout',
  'warn-only',
  'show-openssf-scorecard',
  'warn-on-openssf-scorecard-level',
  'show-patched-versions',
];

const NOW = new Date('2026-12-05T12:00:00Z');
const daysAgo = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const PROVENANCE = { provenance: { predicateType: 'https://slsa.dev/provenance/v1' } };
const trusted = (extra = {}) => ({
  _npmUser: { name: 'GitHub Actions', trustedPublisher: { id: 'github' } },
  dist: { attestations: PROVENANCE },
  ...extra,
});
const manual = (extra = {}) => ({ _npmUser: { name: 'maintainer' }, dist: {}, ...extra });

/** A registry document: `versions` maps version → [days ago, manifest fields]. */
function packument(versions, createdDaysAgo = 1000) {
  const doc = { versions: {}, time: { created: daysAgo(createdDaysAgo) } };
  for (const [version, [age, fields]] of Object.entries(versions)) {
    doc.versions[version] = {
      version,
      license: 'MIT',
      repository: { type: 'git', url: 'git+https://example.test/repo.git' },
      ...fields,
    };
    doc.time[version] = daysAgo(age);
  }
  return doc;
}

const POLICY = {
  allowLicenses: new Set(['MIT', 'ISC', 'Apache-2.0', 'Apache-2.0 WITH LLVM-exception']),
  licenseExceptions: new Set(['@img/sharp-libvips-linux-x64']),
  trustExcludes: new Set(['vercel@66.6.0']),
};

function vet(name, version, doc, extra = {}) {
  return evaluatePackage({
    name,
    version,
    packument: doc,
    vulnIds: [],
    weeklyDownloads: 50_000,
    now: NOW,
    policy: POLICY,
    ...extra,
  });
}
const checks = (result, level) =>
  result.findings.filter((f) => f.level === level).map((f) => f.check);

describe('arguments', () => {
  test('parseSpec accepts exact versions, scoped or not', () => {
    assert.deepEqual(parseSpec('better-auth@1.7.28'), { name: 'better-auth', version: '1.7.28' });
    assert.deepEqual(parseSpec('@img/sharp-win32-x64@0.35.5'), {
      name: '@img/sharp-win32-x64',
      version: '0.35.5',
    });
    assert.deepEqual(parseSpec('a@1.0.0-rc.1'), { name: 'a', version: '1.0.0-rc.1' });
  });

  test('parseSpec refuses ranges, tags and missing versions', () => {
    for (const spec of [
      'better-auth',
      'better-auth@^1.7.0',
      'better-auth@latest',
      '@img/sharp',
      '@1.0.0',
      'a@1.0',
    ]) {
      assert.equal(parseSpec(spec), null, spec);
    }
  });

  test('encodePackageName escapes the scope slash only', () => {
    assert.equal(encodePackageName('@types/node'), '@types%2Fnode');
    assert.equal(encodePackageName('cross-spawn'), 'cross-spawn');
  });
});

describe('evaluatePackage', () => {
  test('a clean, old, trusted, MIT package passes', () => {
    const doc = packument({ '1.0.0': [400, trusted()], '1.0.1': [30, trusted()] });
    const result = vet('pkg', '1.0.1', doc);
    assert.equal(result.status, 'PASS');
    assert.equal(result.provenance, true);
    assert.equal(result.trust, 'trusted publisher');
    assert.equal(result.license, 'MIT');
    assert.deepEqual(result.findings, []);
  });

  test('an unknown package or version fails', () => {
    assert.deepEqual(checks(vet('nope', '1.0.0', null), 'FAIL'), ['exists']);
    const doc = packument({ '1.0.0': [400, manual()] });
    assert.deepEqual(checks(vet('pkg', '9.9.9', doc), 'FAIL'), ['exists']);
  });

  test('a deprecated version fails', () => {
    const doc = packument({ '1.0.0': [400, manual({ deprecated: 'use pkg2' })] });
    const result = vet('pkg', '1.0.0', doc);
    assert.equal(result.status, 'FAIL');
    assert.deepEqual(checks(result, 'FAIL'), ['deprecated']);
  });

  test('a version younger than 7 days fails; 7 days passes', () => {
    const young = packument({ '1.0.0': [6.9, manual()] });
    assert.deepEqual(checks(vet('pkg', '1.0.0', young), 'FAIL'), ['age']);
    const week = packument({ '1.0.0': [7, manual()] });
    assert.equal(vet('pkg', '1.0.0', week).status, 'PASS');
  });

  test('any OSV id fails, including malicious-package reports', () => {
    const doc = packument({ '7.0.6': [400, manual()] });
    const result = vet('cross-spawn', '7.0.6', doc, {
      vulnIds: ['MAL-2026-1', 'GHSA-ghv9-86vm-4v8m'],
    });
    assert.equal(result.status, 'FAIL');
    assert.deepEqual(result.vulnIds, ['GHSA-ghv9-86vm-4v8m', 'MAL-2026-1']);
    const messages = result.findings.map((f) => f.message).join(' ');
    assert.match(messages, /vulnerability GHSA-ghv9-86vm-4v8m/);
    assert.match(messages, /malicious-package report MAL-2026-1/);
  });

  test('a trust downgrade fails', () => {
    const doc = packument({
      '2.2.1': [60, trusted()],
      '2.2.2': [50, manual()],
      '2.2.4': [9, trusted()],
    });
    const result = vet('lefthook', '2.2.2', doc);
    assert.equal(result.status, 'FAIL');
    assert.deepEqual(checks(result, 'FAIL'), ['trust']);
    assert.match(result.trust, /^DOWNGRADE \(none < earlier trusted publisher\)$/);
    const bumped = vet('lefthook', '2.2.4', doc);
    assert.deepEqual(checks(bumped, 'FAIL'), []);
    assert.equal(bumped.trust, 'trusted publisher');
  });

  test('a downgrade listed in trustPolicyExclude is EXCEPTED, not FAIL', () => {
    const trustedNoProvenance = {
      _npmUser: { name: 'GitHub Actions', trustedPublisher: { id: 'github' } },
      dist: {},
    };
    const doc = packument({ '50.0.0': [200, trusted()], '66.6.0': [30, trustedNoProvenance] });
    const result = vet('vercel', '66.6.0', doc);
    assert.equal(result.status, 'PASS');
    assert.deepEqual(checks(result, 'EXCEPTED'), ['trust']);
    assert.match(result.trust, /^EXCEPTED/);
  });

  test('an exception that pnpm no longer needs is a WARN (stale entry)', () => {
    const doc = packument({ '66.6.0': [30, manual()] });
    const result = vet('vercel', '66.6.0', doc);
    assert.equal(result.status, 'WARN');
    assert.deepEqual(checks(result, 'WARN'), ['trust']);
  });

  test('a publisher change is a WARN', () => {
    const doc = packument({
      '1.0.0': [400, manual()],
      '1.0.1': [100, { _npmUser: { name: 'someone-else' } }],
    });
    const result = vet('pkg', '1.0.1', doc);
    assert.equal(result.status, 'WARN');
    assert.deepEqual(checks(result, 'WARN'), ['publisher']);
  });

  test('install scripts, hasInstallScript and gypfile are WARNs', () => {
    const doc = packument({
      '1.0.0': [400, manual({ scripts: { postinstall: 'node x.js', test: 'x' } })],
      '1.0.1': [300, manual({ hasInstallScript: true })],
      '1.0.2': [200, manual({ gypfile: true })],
    });
    assert.deepEqual(vet('pkg', '1.0.0', doc).installScripts, ['postinstall']);
    assert.deepEqual(vet('pkg', '1.0.1', doc).installScripts, ['hasInstallScript']);
    assert.deepEqual(vet('pkg', '1.0.2', doc).installScripts, ['gypfile']);
    assert.deepEqual(checks(vet('pkg', '1.0.0', doc), 'WARN'), ['scripts']);
  });

  test('a license outside the allow-list fails, unless the package is a named exception', () => {
    const doc = packument({ '1.3.4': [100, manual({ license: 'LGPL-3.0-or-later' })] });
    assert.deepEqual(checks(vet('copyleft', '1.3.4', doc), 'FAIL'), ['license']);
    assert.equal(vet('@img/sharp-libvips-linux-x64', '1.3.4', doc).status, 'PASS');
  });

  test('a missing or invalid license fails', () => {
    const missing = packument({ '1.0.0': [100, manual({ license: undefined })] });
    assert.deepEqual(checks(vet('pkg', '1.0.0', missing), 'FAIL'), ['license']);
    const invalid = packument({ '1.0.0': [100, manual({ license: 'MIT and ISC' })] });
    assert.deepEqual(checks(vet('pkg', '1.0.0', invalid), 'FAIL'), ['license']);
  });

  test('a missing repository is a WARN', () => {
    const doc = packument({ '1.0.0': [100, manual({ repository: undefined })] });
    assert.deepEqual(checks(vet('pkg', '1.0.0', doc), 'WARN'), ['repository']);
  });

  test('a package created less than 90 days ago is a WARN', () => {
    const doc = packument({ '1.0.0': [30, manual()] }, 30);
    assert.deepEqual(checks(vet('pkg', '1.0.0', doc), 'WARN'), ['young']);
  });

  test('fewer than 1000 weekly downloads is a WARN; unknown downloads is not', () => {
    const doc = packument({ '1.0.0': [100, manual()] });
    assert.deepEqual(checks(vet('pkg', '1.0.0', doc, { weeklyDownloads: 999 }), 'WARN'), [
      'popularity',
    ]);
    assert.equal(vet('pkg', '1.0.0', doc, { weeklyDownloads: null }).status, 'PASS');
  });

  test('no provenance on a package that never had any is only INFO (PASS)', () => {
    const doc = packument({ '0.1.2': [900, manual()], '0.1.3': [600, manual()] });
    const result = vet('uqr', '0.1.3', doc);
    assert.equal(result.status, 'PASS');
    assert.equal(result.provenance, false);
    assert.equal(result.trust, 'none');
  });
});

describe('trust rule (pnpm 11.29.0)', () => {
  test('trusted publishing without provenance ranks as no evidence', () => {
    assert.equal(getTrustEvidence({ _npmUser: { trustedPublisher: {} }, dist: {} }), undefined);
    assert.equal(getTrustEvidence(trusted()), 'trustedPublisher');
    assert.equal(getTrustEvidence({ dist: { attestations: PROVENANCE } }), 'provenance');
    assert.equal(getTrustEvidence({ _npmUser: { approver: { name: 'x' } } }), 'stagedPublish');
  });

  test('earlier means earlier by publish date, not by semver', () => {
    // semver@6.3.1 was published after semver@7.x gained provenance: pnpm refuses it.
    const doc = packument({
      '7.5.0': [700, { dist: { attestations: PROVENANCE } }],
      '6.3.1': [600, manual()],
    });
    assert.equal(checkTrust(doc, '6.3.1', false).status, 'downgrade');
    // A version published before any provenance existed is fine.
    const older = packument({
      '6.3.1': [800, manual()],
      '7.5.0': [700, { dist: { attestations: PROVENANCE } }],
    });
    assert.equal(checkTrust(older, '6.3.1', false).status, 'ok');
  });

  test('prereleases are ignored for a stable version, and counted for a prerelease', () => {
    const doc = packument({
      '2.0.0-rc.1': [300, trusted()],
      '1.9.0': [200, manual()],
      '2.0.0-rc.2': [100, manual()],
    });
    assert.equal(checkTrust(doc, '1.9.0', false).status, 'ok');
    assert.equal(checkTrust(doc, '2.0.0-rc.2', false).status, 'downgrade');
  });

  test('a stronger level is never a downgrade, a weaker one is', () => {
    const doc = packument({
      '1.0.0': [300, { dist: { attestations: PROVENANCE } }],
      '1.1.0': [200, trusted()],
    });
    assert.equal(checkTrust(doc, '1.1.0', false).status, 'ok');
    const weaker = packument({
      '1.0.0': [300, trusted()],
      '1.1.0': [200, { dist: { attestations: PROVENANCE } }],
    });
    assert.equal(checkTrust(weaker, '1.1.0', false).status, 'downgrade');
  });

  test('a version without a publish time fails the trust check', () => {
    const doc = packument({ '1.0.0': [300, manual()] });
    delete doc.time['1.0.0'];
    assert.equal(checkTrust(doc, '1.0.0', false).status, 'no-time');
  });
});

describe('licenses', () => {
  const allowed = new Set(['MIT', 'ISC', 'Apache-2.0 WITH LLVM-exception']);
  test('SPDX OR needs one allowed side, AND needs both, WITH matches as written', () => {
    assert.equal(isLicenseAllowed('MIT', allowed), true);
    assert.equal(isLicenseAllowed('(MIT OR GPL-3.0-only)', allowed), true);
    assert.equal(isLicenseAllowed('MIT AND GPL-3.0-only', allowed), false);
    assert.equal(isLicenseAllowed('(MIT AND ISC)', allowed), true);
    assert.equal(isLicenseAllowed('Apache-2.0 WITH LLVM-exception', allowed), true);
    assert.equal(isLicenseAllowed('Apache-2.0', allowed), false);
  });

  test('missing or invalid SPDX expressions are unresolved (null)', () => {
    for (const expression of [
      null,
      '',
      'MIT and ISC',
      '(MIT',
      'MIT OR',
      'SEE LICENSE IN LICENSE',
    ]) {
      assert.equal(isLicenseAllowed(expression, allowed), null, String(expression));
    }
  });

  test('readLicense accepts string, object and legacy array forms', () => {
    assert.equal(readLicense({ license: 'MIT' }), 'MIT');
    assert.equal(readLicense({ license: { type: 'ISC' } }), 'ISC');
    assert.equal(
      readLicense({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }),
      '(MIT OR Apache-2.0)',
    );
    assert.equal(readLicense({}), null);
  });
});

describe('policy files', () => {
  test('every key of dependency-review-config.yml is a real input of the pinned action', () => {
    const keys = readTopLevelKeys(configText);
    assert.ok(keys.length >= 8, 'config file has keys');
    const unknown = keys.filter((k) => !ACTION_INPUTS.includes(k));
    assert.deepEqual(unknown, [], `keys the action would silently ignore: ${unknown.join(', ')}`);
    for (const required of [
      'fail-on-severity',
      'fail-on-scopes',
      'license-check',
      'allow-licenses',
      'comment-summary-in-pr',
    ]) {
      assert.ok(keys.includes(required), `missing ${required}`);
    }
  });

  test('the license policy is read from the config file (allow-list and named exceptions)', () => {
    const { allowLicenses, licenseExceptions } = readLicensePolicy(configText);
    assert.ok(allowLicenses.has('MIT'));
    assert.ok(allowLicenses.has('CC-BY-4.0'), 'trailing comments are stripped');
    for (const forbidden of ['LGPL-3.0-or-later', 'GPL-3.0-only', 'EPL-2.0', 'AGPL-3.0-only']) {
      assert.ok(!allowLicenses.has(forbidden), `${forbidden} must stay a named exception`);
    }
    assert.ok(licenseExceptions.has('@img/sharp-libvips-linux-x64'), 'scoped purl decoded');
    assert.ok(licenseExceptions.has('elkjs'));
  });

  test('trustPolicyExclude holds only exact name@version entries (decision D6)', () => {
    const entries = readTrustExcludes(workspaceText);
    assert.ok(entries.length > 0, 'trustPolicyExclude is present');
    assert.deepEqual(entries.map(validateTrustExclude).filter(Boolean), []);
    assert.equal(new Set(entries).size, entries.length, 'no duplicate entry');
    assert.ok(
      !entries.some((e) => e.startsWith('lefthook@')),
      'lefthook is bumped, never excepted',
    );
    assert.match(workspaceText, /^trustPolicy: no-downgrade\b/m);
  });

  test('validateTrustExclude refuses name-only, range, union and wildcard entries', () => {
    assert.equal(validateTrustExclude('prisma@7.10.1'), null);
    assert.equal(validateTrustExclude('@vercel/node@32.0.0'), null);
    for (const entry of [
      'prisma',
      'prisma@^7.10.0',
      'prisma@7.10.0 || 7.10.1',
      '@vercel/*',
      'prisma@7.x',
    ]) {
      assert.notEqual(validateTrustExclude(entry), null, entry);
    }
  });
});

describe('OSV and output', () => {
  test('readOsvResults maps ids per query and rejects a short answer', () => {
    const json = { results: [{ vulns: [{ id: 'GHSA-ghv9-86vm-4v8m', modified: 'x' }] }, {}] };
    assert.deepEqual(readOsvResults(json, 2), [['GHSA-ghv9-86vm-4v8m'], []]);
    assert.throws(() => readOsvResults(json, 3), /unexpected OSV/);
    assert.throws(() => readOsvResults({}, 1), /unexpected OSV/);
  });

  test('table cells escape backslashes before pipes, and flatten newlines', () => {
    // A trailing backslash must not cancel the pipe escape (`X\|` would end the cell early).
    assert.equal(cell('X\\|Y'), 'X\\\\\\|Y');
    assert.equal(cell('a\\'), 'a\\\\');
    assert.equal(cell('line1\r\nline2'), 'line1 line2');
  });

  test('overall status, exit codes and table rows', () => {
    const doc = packument({ '1.0.0': [100, manual({ license: 'MIT OR X|Y' })] });
    const row = formatRow(vet('pkg', '1.0.0', doc));
    assert.ok(row.includes('MIT OR X\\|Y'), 'pipes are escaped');
    assert.equal(row.split(' | ').length, 11);
    assert.equal(overallStatus([{ status: 'PASS' }, { status: 'WARN' }]), 'WARN');
    assert.equal(overallStatus([{ status: 'WARN' }, { status: 'FAIL' }]), 'FAIL');
    assert.equal(exitCodeFor('PASS'), 0);
    assert.equal(exitCodeFor('WARN'), 0);
    assert.equal(exitCodeFor('FAIL'), 1);
  });
});

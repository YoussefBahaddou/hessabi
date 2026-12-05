// Unit tests for the lockfile comparison (ADR-0009). Fixtures only, no network, no git.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { diffLockfiles, readLockfilePackages, splitPackageKey } from './lockfile-diff.mjs';

const lockfile = (packages, snapshots = '') => `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

importers:

  .:
    devDependencies:
      lefthook:
        specifier: 2.2.2
        version: 2.2.2

packages:

${packages}
snapshots:
${snapshots}`;

const BASE = lockfile(`  '@img/sharp-win32-x64@0.35.5':
    resolution: {integrity: sha512-aaa}
    cpu: [x64]

  lefthook-windows-x64@2.2.2:
    resolution: {integrity: sha512-bbb}

  lefthook@2.2.2:
    resolution: {integrity: sha512-ccc}
    hasBin: true

`);

describe('lockfile-diff', () => {
  test('splitPackageKey handles scoped and unscoped keys', () => {
    assert.deepEqual(splitPackageKey('@img/sharp-win32-x64@0.35.5'), {
      name: '@img/sharp-win32-x64',
      version: '0.35.5',
    });
    assert.deepEqual(splitPackageKey('lefthook@2.2.4'), { name: 'lefthook', version: '2.2.4' });
    assert.equal(splitPackageKey('noversion'), null);
  });

  test('reads only the packages section, with quoted keys and resolutions', () => {
    const packages = readLockfilePackages(BASE);
    assert.deepEqual(
      [...packages.keys()],
      ['@img/sharp-win32-x64@0.35.5', 'lefthook-windows-x64@2.2.2', 'lefthook@2.2.2'],
    );
    assert.equal(packages.get('lefthook@2.2.2'), '{integrity: sha512-ccc}');
  });

  test('identical lockfiles have no change', () => {
    assert.deepEqual(diffLockfiles(BASE, BASE), []);
    assert.deepEqual(diffLockfiles(BASE, BASE.replace(/\n/g, '\r\n')), []);
  });

  test('a bumped version is added; the removed one is ignored; snapshots are ignored', () => {
    const head = lockfile(
      `  '@img/sharp-win32-x64@0.35.5':
    resolution: {integrity: sha512-aaa}

  lefthook-windows-x64@2.2.4:
    resolution: {integrity: sha512-ddd}

  lefthook@2.2.4:
    resolution: {integrity: sha512-eee}

`,
      `  lefthook@2.2.4: {}
  evil@6.6.6: {}
`,
    );
    assert.deepEqual(
      diffLockfiles(BASE, head).map((c) => `${c.kind} ${c.name}@${c.version}`),
      ['added lefthook-windows-x64@2.2.4', 'added lefthook@2.2.4'],
    );
  });

  test('a changed integrity for the same version is reported as changed', () => {
    const head = BASE.replace('sha512-ccc', 'sha512-zzz');
    assert.deepEqual(diffLockfiles(BASE, head), [
      { key: 'lefthook@2.2.2', name: 'lefthook', version: '2.2.2', kind: 'changed' },
    ]);
  });

  test('no lockfile at the base ref makes every entry new', () => {
    assert.equal(diffLockfiles(null, BASE).length, 3);
  });
});

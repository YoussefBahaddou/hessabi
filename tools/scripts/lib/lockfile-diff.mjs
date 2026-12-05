// Lockfile comparison for the dependency vet tool (ADR-0009). Pure functions, no YAML library:
// pnpm-lock.yaml v9 lists every resolved package once under `packages:`, as a two-space-indented
// key `name@version:` (quoted when it starts with `@`), followed by its `resolution:` line.

/** Splits a `packages:` key such as `@scope/name@1.2.3` into its name and version. */
export function splitPackageKey(key) {
  const at = key.startsWith('@') ? key.indexOf('@', 1) : key.indexOf('@');
  if (at <= 0) return null;
  return { name: key.slice(0, at), version: key.slice(at + 1) };
}

/** Map of `name@version` → resolution text, read from the `packages:` section. */
export function readLockfilePackages(text) {
  const packages = new Map();
  if (typeof text !== 'string') return packages;
  let inPackages = false;
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      inPackages = /^packages:\s*$/.test(line);
      current = null;
      continue;
    }
    if (!inPackages) continue;
    const key = /^ {2}(?! )(['"]?)(.+?)\1:\s*$/.exec(line);
    if (key) {
      current = key[2];
      packages.set(current, '');
      continue;
    }
    const resolution = /^ {4}resolution:\s*(.+)$/.exec(line);
    if (resolution && current) packages.set(current, resolution[1].trim());
  }
  return packages;
}

/**
 * Entries of `headText` that are new, or whose resolution (integrity or tarball) changed,
 * compared with `baseText`. A null base (no lockfile at the ref) makes every entry new.
 * Sorted by key; removed entries are ignored.
 */
export function diffLockfiles(baseText, headText) {
  const base = readLockfilePackages(baseText);
  const head = readLockfilePackages(headText);
  const changes = [];
  for (const [key, resolution] of head) {
    const kind = !base.has(key) ? 'added' : base.get(key) !== resolution ? 'changed' : null;
    if (!kind) continue;
    const parts = splitPackageKey(key);
    if (parts) changes.push({ key, ...parts, kind });
  }
  return changes.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

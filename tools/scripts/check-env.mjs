// Environment-variable documentation check. Node only, no dependency. Run from anywhere:
//   node tools/scripts/check-env.mjs
//
// Scans apps/*/src, packages/*/src, packages/*/scripts, packages/*/prisma7.config.ts,
// tools/*/src and tools/scripts/*.mjs for named reads of the process environment (the dot form,
// the bracket form and destructuring; see envReferences below), and fails when a name is
// neither allowlisted nor documented in docs/environment.md (a table row whose first cell is
// the name in backticks). The script never reads the environment or any .env file. It scans
// itself too, so its comments must not contain an example of such a read.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const docFile = join(root, 'docs', 'environment.md');
const scanRoots = ['apps', 'packages', 'tools'];
const skippedDirs = new Set(['node_modules', '.next', 'generated', 'coverage', 'dist', '.turbo']);
const extensions = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
// Provided by the platform or the toolchain, not by us (docs/environment.md lists them too).
const allowlist = new Set(['NODE_ENV', 'CI', 'VERCEL_REGION', 'NEXT_RUNTIME']);

// Only these locations are scanned (forward slashes).
const scannedPaths = [
  /^apps\/[^/]+\/src\//,
  /^packages\/[^/]+\/src\//,
  /^packages\/[^/]+\/scripts\//,
  /^packages\/[^/]+\/prisma7\.config\.ts$/,
  /^tools\/[^/]+\/src\//,
  /^tools\/scripts\/[^/]+\.mjs$/,
];

const problems = [];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skippedDirs.has(entry.name)) yield* walk(join(dir, entry.name));
    } else if (extensions.test(entry.name)) {
      yield join(dir, entry.name);
    }
  }
}

function documentedNames() {
  let text;
  try {
    text = readFileSync(docFile, 'utf8');
  } catch {
    problems.push('docs/environment.md: cannot be read');
    return new Set();
  }
  const names = new Set();
  for (const line of text.split('\n')) {
    const match = /^\|\s*`([A-Z][A-Z0-9_]*)`/.exec(line);
    if (match?.[1]) names.add(match[1]);
  }
  return names;
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

/** Yields { name, index } for every named access to process.env in `text`. */
function* envReferences(text) {
  for (const match of text.matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
    yield { name: match[1], index: match.index };
  }
  for (const match of text.matchAll(/process\.env\[\s*['"]([^'"]+)['"]\s*\]/g)) {
    yield { name: match[1], index: match.index };
  }
  for (const match of text.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g)) {
    for (const part of (match[1] ?? '').split(',')) {
      const name = /^\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(part)?.[1];
      if (name) yield { name, index: match.index };
    }
  }
}

const documented = documentedNames();
const used = new Map();
let referenceCount = 0;
const filesWithReferences = new Set();

for (const scanRoot of scanRoots) {
  for (const file of walk(join(root, scanRoot))) {
    const rel = relative(root, file).split(sep).join('/');
    if (!scannedPaths.some((pattern) => pattern.test(rel))) continue;
    const text = readFileSync(file, 'utf8');
    for (const { name, index } of envReferences(text)) {
      referenceCount += 1;
      filesWithReferences.add(rel);
      if (allowlist.has(name) || documented.has(name)) continue;
      const spot = `${rel}:${lineOf(text, index)}`;
      used.set(name, [...(used.get(name) ?? []), spot]);
    }
  }
}

for (const [name, spots] of used) {
  problems.push(`${name}: used but not documented in docs/environment.md (${spots.join(', ')})`);
}

if (problems.length > 0) {
  console.error('Environment check failed:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(
  `check-env: ${referenceCount} variable references in ${filesWithReferences.size} files, all documented`,
);

// Internationalisation checks (ADR-0006). Node only, no dependency. Run from anywhere:
//   node tools/scripts/check-i18n.mjs
//
// (a) apps/web/messages/fr.json and ar.json have identical keys and no empty value.
// (b) no .ts/.tsx file under apps/web/src or packages/ui/src uses a physical-direction class
//     (ml- mr- pl- pr- left-N right-N text-left text-right): use logical classes instead
//     (ms- me- ps- pe- start- end- text-start text-end) so that the Arabic RTL layout works.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const messagesDir = join(root, 'apps', 'web', 'messages');
const sourceDirs = [join(root, 'apps', 'web', 'src'), join(root, 'packages', 'ui', 'src')];
const skippedDirs = new Set(['node_modules', '.next', 'generated', 'coverage']);

// A class token must not be preceded by a word character or a dash (so "scroll-pl-" or
// "gap-left-" do not match), but a variant prefix such as "md:" or "!" may precede it.
const physicalClasses = [
  { name: 'ml-*', pattern: /(?<![\w-])-?ml-(?=[\w[(])/g, fix: 'ms-*' },
  { name: 'mr-*', pattern: /(?<![\w-])-?mr-(?=[\w[(])/g, fix: 'me-*' },
  { name: 'pl-*', pattern: /(?<![\w-])pl-(?=[\w[(])/g, fix: 'ps-*' },
  { name: 'pr-*', pattern: /(?<![\w-])pr-(?=[\w[(])/g, fix: 'pe-*' },
  {
    name: 'left-N',
    pattern: /(?<![\w-])-?left-(?=\d|\[|px(?![\w-])|full(?![\w-])|auto(?![\w-]))/g,
    fix: 'start-*',
  },
  {
    name: 'right-N',
    pattern: /(?<![\w-])-?right-(?=\d|\[|px(?![\w-])|full(?![\w-])|auto(?![\w-]))/g,
    fix: 'end-*',
  },
  { name: 'text-left', pattern: /(?<![\w-])text-left(?![\w-])/g, fix: 'text-start' },
  { name: 'text-right', pattern: /(?<![\w-])text-right(?![\w-])/g, fix: 'text-end' },
];

const problems = [];

function flatten(value, prefix, out, file) {
  if (typeof value === 'string') {
    out.set(prefix, value);
  } else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix === '' ? key : `${prefix}.${key}`, out, file);
    }
  } else {
    problems.push(`${file}: "${prefix}" must be a string or an object`);
  }
}

function loadMessages(locale) {
  const file = `apps/web/messages/${locale}.json`;
  const keys = new Map();
  try {
    flatten(JSON.parse(readFileSync(join(messagesDir, `${locale}.json`), 'utf8')), '', keys, file);
  } catch (error) {
    problems.push(
      `${file}: cannot be read as JSON (${error instanceof Error ? error.message : error})`,
    );
  }
  return { file, keys };
}

function checkMessages() {
  const fr = loadMessages('fr');
  const ar = loadMessages('ar');

  for (const key of fr.keys.keys()) {
    if (!ar.keys.has(key)) problems.push(`${ar.file}: missing key "${key}" (present in fr.json)`);
  }
  for (const key of ar.keys.keys()) {
    if (!fr.keys.has(key)) problems.push(`${fr.file}: missing key "${key}" (present in ar.json)`);
  }
  for (const { file, keys } of [fr, ar]) {
    for (const [key, text] of keys) {
      if (text.trim() === '') problems.push(`${file}: empty value for "${key}"`);
    }
  }
  return fr.keys.size;
}

function* sourceFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skippedDirs.has(entry.name)) yield* sourceFiles(join(dir, entry.name));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      yield join(dir, entry.name);
    }
  }
}

function checkClasses() {
  let scanned = 0;
  for (const dir of sourceDirs) {
    for (const file of sourceFiles(dir)) {
      scanned += 1;
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        for (const { name, pattern, fix } of physicalClasses) {
          pattern.lastIndex = 0;
          if (pattern.test(line)) {
            const where = `${relative(root, file).replaceAll('\\', '/')}:${index + 1}`;
            problems.push(`${where}: physical-direction class "${name}" (use ${fix})`);
          }
        }
      });
    }
  }
  return scanned;
}

const keyCount = checkMessages();
const fileCount = checkClasses();

if (problems.length > 0) {
  console.error('i18n check FAILED:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(
  `i18n check passed (${keyCount} keys in fr and ar, ${fileCount} source files without physical-direction classes)`,
);

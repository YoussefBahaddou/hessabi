// Pure rules of the dependency vet tool (ADR-0009). No network, no file system, no clock:
// every input, including `now`, is passed in, so each rule is unit-tested with fixtures.
//
// The trust rule copies pnpm 11.29.0's own `trustPolicy: no-downgrade` check
// (`failIfTrustDowngraded` and `getTrustEvidence` in pnpm/dist/pnpm.mjs), so the vet tool and
// `pnpm install` refuse the same versions.

export const MIN_AGE_DAYS = 7; // pnpm-workspace.yaml minimumReleaseAge (10080 minutes)
export const YOUNG_PACKAGE_DAYS = 90;
export const LOW_WEEKLY_DOWNLOADS = 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** True for an exact semver version such as `1.2.3` or `1.2.3-rc.1` (no range, no tag). */
export function isExactVersion(version) {
  return typeof version === 'string' && SEMVER.test(version);
}

export function isPrerelease(version) {
  const match = SEMVER.exec(version);
  return match != null && match[4] != null;
}

/**
 * Splits `name@version` (scoped or not). Returns null when the text is not a package name
 * followed by an exact version.
 */
export function parseSpec(spec) {
  if (typeof spec !== 'string') return null;
  const at = spec.startsWith('@') ? spec.indexOf('@', 1) : spec.indexOf('@');
  if (at <= 0) return null;
  const name = spec.slice(0, at);
  const version = spec.slice(at + 1);
  if (!/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name)) return null;
  if (!isExactVersion(version)) return null;
  return { name, version };
}

/** `@scope/name` → `@scope%2Fname`, as the npm registry and the downloads API expect. */
export function encodePackageName(name) {
  return name.startsWith('@') ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
}

// ---------------------------------------------------------------------------------------------
// Trust (pnpm 11.29.0 rule)

export const TRUST_RANK = { stagedPublish: 3, trustedPublisher: 2, provenance: 1 };

const TRUST_LABEL = {
  stagedPublish: 'staged publish',
  trustedPublisher: 'trusted publisher',
  provenance: 'provenance',
};

export function trustLabel(evidence) {
  return evidence == null ? 'none' : TRUST_LABEL[evidence];
}

/** pnpm's `getTrustEvidence`: trusted publishing counts only together with provenance. */
export function getTrustEvidence(manifest) {
  if (manifest?._npmUser?.approver) return 'stagedPublish';
  const provenance = manifest?.dist?.attestations?.provenance;
  if (manifest?._npmUser?.trustedPublisher && provenance) return 'trustedPublisher';
  if (provenance) return 'provenance';
  return undefined;
}

/**
 * pnpm's `detectStrongestTrustEvidenceBeforeDate`: the strongest evidence among the versions
 * published strictly earlier (by date, not by semver). Prereleases are skipped unless the
 * checked version is itself a prerelease.
 */
export function strongestEarlierEvidence(packument, version) {
  const before = Date.parse(packument.time?.[version]);
  const excludePrerelease = !isPrerelease(version);
  let best;
  for (const other of Object.keys(packument.versions ?? {})) {
    if (excludePrerelease && isPrerelease(other)) continue;
    const publishedAt = Date.parse(packument.time?.[other]);
    if (!(publishedAt < before)) continue;
    const evidence = getTrustEvidence(packument.versions[other]);
    if (!evidence) continue;
    if (best === undefined || TRUST_RANK[evidence] > TRUST_RANK[best]) best = evidence;
  }
  return best;
}

/**
 * Returns `{ status, current, earlier }` where status is:
 * - `ok`: no earlier version had stronger evidence;
 * - `downgrade`: pnpm would refuse this version;
 * - `excepted`: pnpm would refuse it, but it is listed in trustPolicyExclude;
 * - `stale-exception`: listed in trustPolicyExclude although pnpm would accept it;
 * - `no-time`: the registry has no publish time for the version (pnpm fails too).
 */
export function checkTrust(packument, version, excluded) {
  const current = getTrustEvidence(packument.versions?.[version]);
  if (!packument.time?.[version]) return { status: 'no-time', current, earlier: undefined };
  const earlier = strongestEarlierEvidence(packument, version);
  const downgrade =
    earlier != null && (current == null || TRUST_RANK[earlier] > TRUST_RANK[current]);
  if (downgrade) return { status: excluded ? 'excepted' : 'downgrade', current, earlier };
  return { status: excluded ? 'stale-exception' : 'ok', current, earlier };
}

// ---------------------------------------------------------------------------------------------
// Licenses (SPDX expressions, evaluated like the dependency-review action)

function tokenizeSpdx(expression) {
  return expression.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').trim().split(/\s+/).filter(Boolean);
}

/**
 * Evaluates an SPDX expression against the allow-list: `OR` needs one allowed side, `AND` needs
 * both, and `X WITH Y` must be allowed as written. Returns null for a missing or invalid
 * expression (the action calls those "unresolved" and fails them).
 */
export function isLicenseAllowed(expression, allowed) {
  if (typeof expression !== 'string' || expression.trim() === '') return null;
  const tokens = tokenizeSpdx(expression);
  let i = 0;
  const isId = (t) =>
    t != null && /^[A-Za-z0-9][A-Za-z0-9.+-]*$/.test(t) && !/^(AND|OR|WITH)$/.test(t);

  function parseOr() {
    let value = parseAnd();
    while (tokens[i] === 'OR') {
      i += 1;
      const right = parseAnd();
      value = value || right;
    }
    return value;
  }
  function parseAnd() {
    let value = parseAtom();
    while (tokens[i] === 'AND') {
      i += 1;
      const right = parseAtom();
      value = value && right;
    }
    return value;
  }
  function parseAtom() {
    const token = tokens[i];
    if (token === '(') {
      i += 1;
      const value = parseOr();
      if (tokens[i] !== ')') throw new Error('unbalanced parenthesis');
      i += 1;
      return value;
    }
    if (!isId(token)) throw new Error(`unexpected token ${token}`);
    i += 1;
    if (tokens[i] === 'WITH') {
      const exception = tokens[i + 1];
      if (!isId(exception)) throw new Error('WITH needs an exception id');
      i += 2;
      return allowed.has(`${token} WITH ${exception}`);
    }
    return allowed.has(token);
  }

  try {
    const value = parseOr();
    if (i !== tokens.length) return null;
    return value;
  } catch {
    return null;
  }
}

/** The manifest's license as one SPDX expression (legacy `licenses` arrays become `OR`). */
export function readLicense(manifest) {
  const { license, licenses } = manifest ?? {};
  if (typeof license === 'string') return license;
  if (license && typeof license.type === 'string') return license.type;
  if (Array.isArray(licenses)) {
    const types = licenses.map((l) => (typeof l === 'string' ? l : l?.type)).filter(Boolean);
    if (types.length === 1) return types[0];
    if (types.length > 1) return `(${types.join(' OR ')})`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Tiny YAML readers (top-level keys and block lists only; no YAML library)

function unquote(text) {
  const t = text.trim();
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    return t.slice(1, -1);
  }
  return t;
}

function stripComment(line) {
  // A ` #` starts a comment outside quotes; list values here never contain one.
  const match = /\s#.*$/.exec(line);
  return match ? line.slice(0, match.index) : line;
}

/** Top-level keys of a YAML document, in order. */
export function readTopLevelKeys(text) {
  const keys = [];
  for (const raw of text.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_-]+):(?:\s|$)/.exec(raw);
    if (match) keys.push(match[1]);
  }
  return keys;
}

/** Items of the block list under a top-level key (`key:` then `  - item` lines). */
export function readTopLevelList(text, key) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^${key}:\\s*(?:#.*)?$`).test(l));
  if (start === -1) return [];
  const items = [];
  for (const raw of lines.slice(start + 1)) {
    if (/^\S/.test(raw)) break; // next top-level key
    const line = stripComment(raw).trimEnd();
    const match = /^\s+-\s+(.+)$/.exec(line);
    if (match) items.push(unquote(match[1]));
  }
  return items;
}

/** `pkg:npm/%40scope/name[@version]` → `@scope/name`, as the action's purl matching does. */
export function purlToName(purl) {
  const match = /^pkg:npm\/(.+?)(?:@[^/@]+)?$/.exec(purl);
  if (!match) return null;
  return decodeURIComponent(match[1]);
}

/** License policy from .github/dependency-review-config.yml (the single source of truth). */
export function readLicensePolicy(configText) {
  const allowLicenses = new Set(readTopLevelList(configText, 'allow-licenses'));
  const exceptions = new Set(
    readTopLevelList(configText, 'allow-dependencies-licenses').map(purlToName).filter(Boolean),
  );
  return { allowLicenses, licenseExceptions: exceptions };
}

/**
 * A trustPolicyExclude entry is valid for Hessabi only as one exact `name@version`
 * (decision D6): no name-only entry, no range, no `||` union, no wildcard.
 * Returns an error message, or null when the entry is valid.
 */
export function validateTrustExclude(entry) {
  if (entry.includes('*')) return `${entry}: wildcards are not allowed`;
  if (entry.includes('||'))
    return `${entry}: version unions are not allowed, one entry per version`;
  const spec = parseSpec(entry);
  if (!spec) return `${entry}: must be an exact name@version`;
  return null;
}

/** trustPolicyExclude entries from pnpm-workspace.yaml. */
export function readTrustExcludes(workspaceText) {
  return readTopLevelList(workspaceText, 'trustPolicyExclude');
}

// ---------------------------------------------------------------------------------------------
// Package evaluation

const LEVEL_ORDER = { PASS: 0, WARN: 1, FAIL: 2 };

function daysBetween(fromIso, now) {
  const from = Date.parse(fromIso);
  if (Number.isNaN(from)) return null;
  return (now.getTime() - from) / DAY_MS;
}

function installScripts(manifest) {
  const found = ['preinstall', 'install', 'postinstall'].filter(
    (s) => typeof manifest.scripts?.[s] === 'string',
  );
  if (manifest.hasInstallScript === true && found.length === 0) found.push('hasInstallScript');
  if (manifest.gypfile === true) found.push('gypfile');
  return found;
}

/** The version published just before this one (by date), for the publisher comparison. */
function previousVersion(packument, version) {
  const at = Date.parse(packument.time?.[version]);
  let best;
  let bestAt = -Infinity;
  for (const other of Object.keys(packument.versions ?? {})) {
    if (other === version) continue;
    const t = Date.parse(packument.time?.[other]);
    if (t < at && t > bestAt) {
      best = other;
      bestAt = t;
    }
  }
  return best;
}

/**
 * Evaluates one package version. Inputs:
 * - `packument`: the full registry document (null when the name does not exist);
 * - `vulnIds`: OSV ids for this exact version (array);
 * - `weeklyDownloads`: number, or null when unknown;
 * - `now`: Date;
 * - `policy`: `{ allowLicenses: Set, licenseExceptions: Set, trustExcludes: Set }`.
 * Returns the row data, the findings (`{ level, check, message }`) and the status
 * (`PASS`, `WARN` or `FAIL`).
 */
export function evaluatePackage({
  name,
  version,
  packument,
  vulnIds,
  weeklyDownloads,
  now,
  policy,
}) {
  const findings = [];
  const add = (level, check, message) => findings.push({ level, check, message });
  const row = {
    name,
    version,
    ageDays: null,
    provenance: false,
    license: null,
    vulnIds: [...(vulnIds ?? [])].sort(),
    installScripts: [],
    publisher: null,
    trust: '',
  };

  if (!packument) {
    add('FAIL', 'exists', 'package not found in the npm registry');
    return finish(row, findings);
  }
  const manifest = packument.versions?.[version];
  if (!manifest) {
    add('FAIL', 'exists', 'version not found in the npm registry');
    return finish(row, findings);
  }

  if (manifest.deprecated) add('FAIL', 'deprecated', `deprecated: ${manifest.deprecated}`);

  const age = daysBetween(packument.time?.[version], now);
  row.ageDays = age == null ? null : Math.floor(age);
  if (age == null) add('FAIL', 'age', 'no publish time in the registry');
  else if (age < MIN_AGE_DAYS)
    add('FAIL', 'age', `published ${age.toFixed(1)} days ago (< ${MIN_AGE_DAYS})`);

  for (const id of row.vulnIds) {
    const kind = id.startsWith('MAL-') ? 'malicious-package report' : 'vulnerability';
    add('FAIL', 'osv', `${kind} ${id}`);
  }

  row.provenance = Boolean(manifest.dist?.attestations?.provenance);
  const trust = checkTrust(packument, version, policy.trustExcludes.has(`${name}@${version}`));
  const versus = `${trustLabel(trust.current)} < earlier ${trustLabel(trust.earlier)}`;
  switch (trust.status) {
    case 'downgrade':
      row.trust = `DOWNGRADE (${versus})`;
      add('FAIL', 'trust', `trust downgrade: ${versus}`);
      break;
    case 'excepted':
      row.trust = `EXCEPTED (${versus})`;
      add('EXCEPTED', 'trust', `trust downgrade excepted by trustPolicyExclude: ${versus}`);
      break;
    case 'stale-exception':
      row.trust = trustLabel(trust.current);
      add(
        'WARN',
        'trust',
        'listed in trustPolicyExclude but not refused by pnpm: remove the entry',
      );
      break;
    case 'no-time':
      row.trust = 'unknown';
      add('FAIL', 'trust', 'no publish time: pnpm cannot check trust');
      break;
    default:
      row.trust = trustLabel(trust.current);
  }

  row.publisher = manifest._npmUser?.name ?? null;
  const previous = previousVersion(packument, version);
  if (previous) {
    const before = packument.versions[previous]?._npmUser?.name ?? null;
    if (before !== row.publisher) {
      add(
        'WARN',
        'publisher',
        `publisher changed from ${before ?? 'unknown'} (${previous}) to ${row.publisher ?? 'unknown'}`,
      );
    }
  }

  row.installScripts = installScripts(manifest);
  if (row.installScripts.length > 0) {
    add(
      'WARN',
      'scripts',
      `install scripts (${row.installScripts.join(', ')}): needs an allowBuilds decision`,
    );
  }

  row.license = readLicense(manifest);
  if (!policy.licenseExceptions.has(name)) {
    const allowed = isLicenseAllowed(row.license, policy.allowLicenses);
    if (allowed === null)
      add('FAIL', 'license', `missing or invalid license: ${row.license ?? 'none'}`);
    else if (!allowed) add('FAIL', 'license', `license not allowed: ${row.license}`);
  }

  if (!manifest.repository) add('WARN', 'repository', 'no repository field');

  const created = daysBetween(packument.time?.created, now);
  if (created != null && created < YOUNG_PACKAGE_DAYS) {
    add(
      'WARN',
      'young',
      `package created ${Math.floor(created)} days ago (< ${YOUNG_PACKAGE_DAYS})`,
    );
  }

  if (typeof weeklyDownloads === 'number' && weeklyDownloads < LOW_WEEKLY_DOWNLOADS) {
    add('WARN', 'popularity', `${weeklyDownloads} downloads last week (< ${LOW_WEEKLY_DOWNLOADS})`);
  }
  row.weeklyDownloads = weeklyDownloads ?? null;

  return finish(row, findings);
}

function finish(row, findings) {
  let status = 'PASS';
  for (const f of findings) {
    if (f.level in LEVEL_ORDER && LEVEL_ORDER[f.level] > LEVEL_ORDER[status]) status = f.level;
  }
  return { ...row, findings, status };
}

export function overallStatus(results) {
  let status = 'PASS';
  for (const r of results) if (LEVEL_ORDER[r.status] > LEVEL_ORDER[status]) status = r.status;
  return status;
}

export function exitCodeFor(status) {
  return status === 'FAIL' ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// OSV and output

export function buildOsvQueries(packages) {
  return {
    queries: packages.map(({ name, version }) => ({
      package: { name, ecosystem: 'npm' },
      version,
    })),
  };
}

/** OSV ids per query. Throws when the response does not answer every query. */
export function readOsvResults(json, count) {
  if (!json || !Array.isArray(json.results) || json.results.length !== count) {
    throw new Error('unexpected OSV querybatch response');
  }
  return json.results.map((r) => (Array.isArray(r?.vulns) ? r.vulns.map((v) => v.id) : []));
}

export const TABLE_HEADER = [
  '| Package | Age (days) | Provenance | Trust | License | Vulnerabilities | Install scripts | Publisher | Downloads/week | Result | Findings |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
];

/** Markdown table cell: backslashes first, then pipes, so registry text cannot break the row. */
export function cell(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function formatRow(result) {
  const findings = result.findings
    .filter((f) => f.level !== 'PASS')
    .map((f) => `${f.level}: ${f.message}`)
    .join('; ');
  return `| ${[
    `${result.name}@${result.version}`,
    result.ageDays ?? '?',
    result.provenance ? 'yes' : 'no',
    result.trust || '?',
    result.license ?? 'none',
    result.vulnIds.length ? result.vulnIds.join(', ') : 'none',
    result.installScripts.length ? result.installScripts.join(', ') : 'none',
    result.publisher ?? '?',
    result.weeklyDownloads ?? '?',
    result.status,
    findings || '-',
  ]
    .map(cell)
    .join(' | ')} |`;
}

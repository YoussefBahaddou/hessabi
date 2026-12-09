type Rule = readonly [token: string, label: string];

/**
 * Browser tokens, tested in this order: the first match wins. Several browsers also say
 * "Chrome/" or "Safari/", so the specific ones come first.
 */
const BROWSERS: readonly Rule[] = [
  ['Edg/', 'Edge'],
  ['OPR/', 'Opera'],
  ['SamsungBrowser/', 'Samsung Internet'],
  ['CriOS/', 'Chrome'],
  ['FxiOS/', 'Firefox'],
  ['Firefox/', 'Firefox'],
  ['Chrome/', 'Chrome'],
];

/** Android systems also say "Linux", and iOS ones "like Mac OS X": the specific ones come first. */
const SYSTEMS: readonly Rule[] = [
  ['Android', 'Android'],
  ['iPhone', 'iOS'],
  ['iPad', 'iOS'],
  ['iPod', 'iOS'],
  ['Windows', 'Windows'],
  ['CrOS', 'ChromeOS'],
  ['Macintosh', 'macOS'],
  ['Linux', 'Linux'],
];

const UNKNOWN = 'Unknown';

function findLabel(userAgent: string, rules: readonly Rule[]): string {
  return rules.find(([token]) => userAgent.includes(token))?.[1] ?? UNKNOWN;
}

function describeBrowser(userAgent: string): string {
  const known = findLabel(userAgent, BROWSERS);
  if (known !== UNKNOWN) return known;
  // Safari says "Version/<n> ... Safari/<n>", in that order.
  const version = userAgent.indexOf('Version/');
  return version !== -1 && userAgent.includes('Safari/', version) ? 'Safari' : UNKNOWN;
}

/**
 * A short, human label for a device: `"<browser> · <os>"`, for example "Chrome · Android".
 *
 * It reads a few well-known tokens of the user-agent and never echoes any of it back, so the
 * result comes from a fixed vocabulary (far below 120 characters) whatever the input, and
 * the matching uses plain substring search (no regular expression, so no ReDoS).
 */
export function describeUserAgent(userAgent: string | null): string {
  if (userAgent === null || userAgent === '') return `${UNKNOWN} · ${UNKNOWN}`;
  return `${describeBrowser(userAgent)} · ${findLabel(userAgent, SYSTEMS)}`;
}

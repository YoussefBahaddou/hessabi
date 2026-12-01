import { describe, expect, it } from 'vitest';

import { formatDate, formatDh } from './format';

// Built from code points so that no invisible or look-alike character sits in the source.
function codePointRange(from: number, to: number): string {
  return `${String.fromCodePoint(from)}-${String.fromCodePoint(to)}`;
}

// Arabic-Indic (U+0660..U+0669) and extended Arabic-Indic (U+06F0..U+06F9) digits.
const ARABIC_INDIC_DIGITS = new RegExp(
  `[${codePointRange(0x0660, 0x0669)}${codePointRange(0x06f0, 0x06f9)}]`,
);

// French grouping uses U+202F (narrow no-break space) and some locales use U+00A0.
// `\s` matches both and every other Unicode space: compare against a plain space,
// never against the raw string.
function normalize(text: string): string {
  return text.replace(/\s+/g, ' ');
}

describe('formatDh', () => {
  it('groups thousands with a space and appends the unit', () => {
    expect(normalize(formatDh(1250, 'DH'))).toBe('1 250 DH');
  });

  it('uses Latin digits with the Arabic unit', () => {
    const result = formatDh(1250, 'درهم');
    expect(result).not.toMatch(ARABIC_INDIC_DIGITS);
    expect(normalize(result)).toBe('1 250 درهم');
  });

  it('formats small and large whole amounts', () => {
    expect(normalize(formatDh(0, 'DH'))).toBe('0 DH');
    expect(normalize(formatDh(1_000_000, 'DH'))).toBe('1 000 000 DH');
  });

  it('throws when the amount is not a safe integer', () => {
    expect(() => formatDh(12.5, 'DH')).toThrow(RangeError);
    expect(() => formatDh(Number.NaN, 'DH')).toThrow(RangeError);
    expect(() => formatDh(Number.MAX_SAFE_INTEGER + 1, 'DH')).toThrow(RangeError);
  });
});

describe('formatDate', () => {
  // 2026-06-30 23:30 UTC is already 2026-07-01 00:30 in Casablanca (UTC+1 that day), so the test
  // fails if the formatter uses UTC. A past date is used on purpose: tz data for it will not
  // change, whereas the offset of later dates depends on the tz database version.
  const instant = new Date('2026-06-30T23:30:00Z');

  it('shows the Casablanca calendar date in French', () => {
    const result = normalize(formatDate(instant, 'fr'));
    expect(result).toContain('1');
    expect(result).toBe('1 juillet 2026');
  });

  it('shows Latin digits in Arabic', () => {
    const result = formatDate(instant, 'ar');
    expect(result).not.toMatch(ARABIC_INDIC_DIGITS);
    expect(result).toMatch(/^1\s/);
    expect(result).toContain('2026');
    expect(result).toMatch(/\p{Script=Arabic}/u);
  });
});

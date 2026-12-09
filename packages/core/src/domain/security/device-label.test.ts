import { describe, expect, it } from 'vitest';

import { describeUserAgent } from './device-label.ts';

const WEBKIT = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const IOS = 'iPhone; CPU iPhone OS 17_5 like Mac OS X';

const CASES: ReadonlyArray<readonly [name: string, userAgent: string, label: string]> = [
  [
    'Chrome on Android',
    `Mozilla/5.0 (Linux; Android 14; Pixel 8) ${WEBKIT} Chrome/126.0.0.0 Mobile Safari/537.36`,
    'Chrome · Android',
  ],
  [
    'Safari on iOS',
    `Mozilla/5.0 (${IOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1`,
    'Safari · iOS',
  ],
  [
    'Chrome on iOS',
    `Mozilla/5.0 (${IOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1`,
    'Chrome · iOS',
  ],
  [
    'Firefox on iOS',
    `Mozilla/5.0 (${IOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/605.1.15`,
    'Firefox · iOS',
  ],
  [
    'Edge on Windows',
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0`,
    'Edge · Windows',
  ],
  [
    'Firefox on Linux',
    'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
    'Firefox · Linux',
  ],
  [
    'Firefox on Windows',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
    'Firefox · Windows',
  ],
  [
    'Firefox on Android',
    'Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0',
    'Firefox · Android',
  ],
  [
    'Samsung Internet (it also says Chrome/)',
    `Mozilla/5.0 (Linux; Android 14; SM-S918B) ${WEBKIT} SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36`,
    'Samsung Internet · Android',
  ],
  [
    'Safari on macOS',
    `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15`,
    'Safari · macOS',
  ],
  [
    'Chrome on macOS',
    `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${WEBKIT} Chrome/126.0.0.0 Safari/537.36`,
    'Chrome · macOS',
  ],
  [
    'Chrome on Windows',
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/126.0.0.0 Safari/537.36`,
    'Chrome · Windows',
  ],
  [
    'Chrome on Linux',
    `Mozilla/5.0 (X11; Linux x86_64) ${WEBKIT} Chrome/126.0.0.0 Safari/537.36`,
    'Chrome · Linux',
  ],
  [
    'Opera on Windows (it also says Chrome/)',
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/126.0.0.0 Safari/537.36 OPR/111.0.0.0`,
    'Opera · Windows',
  ],
  [
    'Chrome on ChromeOS',
    `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${WEBKIT} Chrome/126.0.0.0 Safari/537.36`,
    'Chrome · ChromeOS',
  ],
  [
    'Safari on iPad',
    'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    'Safari · iOS',
  ],
  [
    'Safari on iPod',
    'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
    'Safari · iOS',
  ],
];

describe('describeUserAgent: real browsers', () => {
  it.each(CASES)('%s', (_name, userAgent, label) => {
    expect(describeUserAgent(userAgent)).toBe(label);
  });

  it('covers at least 12 distinct user agents', () => {
    expect(new Set(CASES.map(([, userAgent]) => userAgent)).size).toBeGreaterThanOrEqual(12);
  });
});

describe('describeUserAgent: unknown and hostile input', () => {
  it('returns "Unknown · Unknown" for null and for the empty string', () => {
    expect(describeUserAgent(null)).toBe('Unknown · Unknown');
    expect(describeUserAgent('')).toBe('Unknown · Unknown');
  });

  it('returns "Unknown · Unknown" for garbage', () => {
    expect(describeUserAgent('???')).toBe('Unknown · Unknown');
    expect(describeUserAgent('   ')).toBe('Unknown · Unknown');
    expect(describeUserAgent('curl/8.8.0')).toBe('Unknown · Unknown');
  });

  it('is case-sensitive, like the tokens browsers send', () => {
    expect(describeUserAgent('chrome/126 android')).toBe('Unknown · Unknown');
  });

  it('needs "Version/" before "Safari/" to say Safari', () => {
    expect(describeUserAgent('Mozilla/5.0 (Macintosh) Safari/605.1.15 Version/17.5')).toBe(
      'Unknown · macOS',
    );
    expect(describeUserAgent('Mozilla/5.0 (Macintosh) Version/17.5')).toBe('Unknown · macOS');
  });

  it('knows the system but not the browser, and the reverse', () => {
    expect(describeUserAgent('SomeApp/1.0 (Windows NT 10.0)')).toBe('Unknown · Windows');
    expect(describeUserAgent('Firefox/127.0')).toBe('Firefox · Unknown');
  });

  it('copes with a 500-character string and never echoes it', () => {
    const long = 'A'.repeat(500);
    expect(describeUserAgent(long)).toBe('Unknown · Unknown');
    const noisy = `${'Chrome/1 Android '.repeat(30)}`;
    expect(noisy.length).toBeGreaterThan(450);
    expect(describeUserAgent(noisy)).toBe('Chrome · Android');
  });

  it('handles input built to stall a regular expression (no regex is used)', () => {
    expect(describeUserAgent(`Version/${'Version/'.repeat(50_000)}`)).toBe('Unknown · Unknown');
    expect(describeUserAgent('Safari/'.repeat(100_000))).toBe('Unknown · Unknown');
  });

  it('never returns more than 120 characters, nor echoes any input text', () => {
    const inputs = [...CASES.map(([, userAgent]) => userAgent), 'x'.repeat(5000), 'é'.repeat(300)];
    for (const input of inputs) {
      const label = describeUserAgent(input);
      expect(label.length).toBeLessThanOrEqual(120);
      expect(label).toMatch(/^[A-Za-z ]+ · [A-Za-z ]+$/);
    }
  });
});

import { describe, expect, it } from 'vitest';

import { defaultLocale, directionOf, isLocale } from './config';

describe('isLocale', () => {
  it('accepts the supported locales only', () => {
    expect(isLocale('fr')).toBe(true);
    expect(isLocale('ar')).toBe(true);
    expect(isLocale('en')).toBe(false);
    expect(isLocale('FR')).toBe(false);
    expect(isLocale('../../etc/passwd')).toBe(false);
    expect(isLocale(undefined)).toBe(false);
    expect(isLocale(42)).toBe(false);
  });
});

describe('directionOf', () => {
  it('is right-to-left for Arabic and left-to-right for French', () => {
    expect(directionOf('ar')).toBe('rtl');
    expect(directionOf('fr')).toBe('ltr');
    expect(directionOf(defaultLocale)).toBe('ltr');
  });
});

import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, isLocale, LOCALES } from './locale.ts';

describe('locale', () => {
  it('offers French and Arabic, French first', () => {
    expect(LOCALES).toEqual(['fr', 'ar']);
    expect(DEFAULT_LOCALE).toBe('fr');
  });

  it('accepts the supported locales', () => {
    expect(isLocale('fr')).toBe(true);
    expect(isLocale('ar')).toBe(true);
  });

  it.each(['en', 'FR', 'fr-MA', ' fr', '', 'undefined'])('rejects the string %j', (value) => {
    expect(isLocale(value)).toBe(false);
  });

  it.each([null, undefined, 0, 1, true, {}, ['fr'], Symbol('fr')])(
    'rejects the non-string value %s',
    (value) => {
      expect(isLocale(value)).toBe(false);
    },
  );
});

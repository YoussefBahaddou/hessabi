import { describe, expect, it } from 'vitest';

import { isPlausibleEmail, normalizeEmail } from './email.ts';

describe('normalizeEmail', () => {
  it('trims and lower-cases', () => {
    expect(normalizeEmail('  Member.One@Example.TEST \n')).toBe('member.one@example.test');
  });

  it('leaves a canonical address unchanged', () => {
    expect(normalizeEmail('a@example.test')).toBe('a@example.test');
  });

  it('is idempotent', () => {
    const once = normalizeEmail(' A@B.Test ');
    expect(normalizeEmail(once)).toBe(once);
  });

  it('keeps the empty string empty', () => {
    expect(normalizeEmail('   ')).toBe('');
  });
});

describe('isPlausibleEmail', () => {
  it.each(['member@example.test', 'a@b.co', 'first.last+tag@sub.example.test', 'é@exemple.test'])(
    'accepts %s',
    (value) => {
      expect(isPlausibleEmail(value)).toBe(true);
    },
  );

  it.each([
    ['empty', ''],
    ['no at sign', 'member.example.test'],
    ['two at signs', 'a@b@example.test'],
    ['empty local part', '@example.test'],
    ['no dot in the domain', 'member@localhost'],
    ['dot only in the local part', 'first.last@localhost'],
    ['empty domain', 'member@'],
    ['a space', 'mem ber@example.test'],
    ['a leading space', ' member@example.test'],
    ['a tab', 'member@exam\tple.test'],
    ['a line break', 'member@example.test\nBcc: x@example.test'],
  ])('rejects %s', (_label, value) => {
    expect(isPlausibleEmail(value)).toBe(false);
  });

  it('accepts 254 characters and rejects 255', () => {
    const domain = '@example.test';
    const at254 = `${'a'.repeat(254 - domain.length)}${domain}`;
    expect(at254).toHaveLength(254);
    expect(isPlausibleEmail(at254)).toBe(true);
    expect(isPlausibleEmail(`a${at254}`)).toBe(false);
  });
});

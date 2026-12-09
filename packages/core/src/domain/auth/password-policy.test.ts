import { describe, expect, it } from 'vitest';

import { checkPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './password-policy.ts';

const context = { email: 'amina.alaoui@example.test', name: 'Amina' };

/** A password of exactly `n` code points that shares nothing with `context`. */
const ofLength = (n: number) => 'x'.repeat(n);

describe('limits', () => {
  it('are 12 and 128', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
  });
});

describe('checkPassword: length', () => {
  it.each([
    [0, 'too_short'],
    [11, 'too_short'],
    [129, 'too_long'],
    [200, 'too_long'],
  ] as const)('rejects %i code points as %s', (length, reason) => {
    expect(checkPassword(ofLength(length), context)).toEqual({ ok: false, reason });
  });

  it.each([12, 13, 64, 127, 128])('accepts %i code points', (length) => {
    expect(checkPassword(ofLength(length), context)).toEqual({ ok: true });
  });

  it('counts an emoji as one character, not two UTF-16 units', () => {
    // 4 characters, 8 UTF-16 units.
    expect(checkPassword('😀😀😀😀', context)).toEqual({ ok: false, reason: 'too_short' });
    // 11 emoji = 22 units, still too short; 12 emoji = 24 units, long enough.
    expect(checkPassword('😀'.repeat(11), context)).toEqual({ ok: false, reason: 'too_short' });
    expect(checkPassword('😀'.repeat(12), context)).toEqual({ ok: true });
  });

  it('accepts 128 emoji (256 UTF-16 units) and rejects 129', () => {
    expect(checkPassword('😀'.repeat(128), context)).toEqual({ ok: true });
    expect(checkPassword('😀'.repeat(129), context)).toEqual({ ok: false, reason: 'too_long' });
  });

  it('rejects a very long input as too long, without scanning it', () => {
    expect(checkPassword(ofLength(1_000_000), context)).toEqual({ ok: false, reason: 'too_long' });
  });

  it('counts a combining sequence by code points', () => {
    // "é" written as e + U+0301: 2 code points each, so 6 of them make 12.
    expect(checkPassword('é'.repeat(6), context)).toEqual({ ok: true });
    expect(checkPassword('é'.repeat(5), context)).toEqual({ ok: false, reason: 'too_short' });
  });

  it('applies no composition rules', () => {
    expect(checkPassword('aaaaaaaaaaaa', context)).toEqual({ ok: true });
    expect(checkPassword('111111111111', context)).toEqual({ ok: true });
    expect(checkPassword('correct horse battery staple', context)).toEqual({ ok: true });
  });

  it('reports the length before the content', () => {
    expect(checkPassword('amina', context)).toEqual({ ok: false, reason: 'too_short' });
  });
});

describe('checkPassword: contains_context', () => {
  it('rejects the product name, in any case', () => {
    expect(checkPassword('my-hessabi-pass', context)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
    expect(checkPassword('XXHESSABIXXXXXX', context)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
  });

  it("rejects the e-mail's local part, in any case", () => {
    expect(checkPassword('1-Amina.Alaoui-1', context)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
  });

  it('rejects the name, in any case', () => {
    expect(checkPassword('xxxAMINAxxxxxxxx', context)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
  });

  it('ignores a name or local part shorter than 4 characters', () => {
    const short = { email: 'ali@example.test', name: 'Ali' };
    expect(checkPassword('my-ali-is-a-long-one', short)).toEqual({ ok: true });
    expect(checkPassword('xx-ali-xx-ali-xx', short)).toEqual({ ok: true });
  });

  it('forbids a local part or name of exactly 4 characters', () => {
    const four = { email: 'omar@example.test', name: 'Zaid' };
    expect(checkPassword('my-omar-is-long', four)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
    expect(checkPassword('my-zaid-is-long', four)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
  });

  it('measures the minimum in code points, not UTF-16 units', () => {
    // Three code points, six UTF-16 units: too short to forbid.
    const emojiName = { email: 'x@example.test', name: '😀😀😀' };
    expect(checkPassword('a😀😀😀a-long-password', emojiName)).toEqual({ ok: true });
  });

  it('does not match the domain of the e-mail', () => {
    expect(checkPassword('a-password-at-example.test', context)).toEqual({ ok: true });
  });

  it('ignores whitespace around the name and the e-mail, and their case', () => {
    const messy = { email: '  AMINA.ALAOUI@Example.TEST ', name: '  AMINA  ' };
    expect(checkPassword('my-amina-is-long', messy)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
    expect(checkPassword('my-amina.alaoui-is-long', messy)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
  });

  it('uses the whole text when the e-mail has no at sign', () => {
    const odd = { email: 'plainstring', name: '' };
    expect(checkPassword('my-plainstring-ok', odd)).toEqual({
      ok: false,
      reason: 'contains_context',
    });
  });

  it('never matches an empty name or e-mail', () => {
    expect(checkPassword('a-perfectly-fine-passphrase', { email: '', name: '' })).toEqual({
      ok: true,
    });
  });

  it('accepts a password unrelated to the member', () => {
    expect(checkPassword('tr0ub4dor-and-the-3-horses', context)).toEqual({ ok: true });
  });
});

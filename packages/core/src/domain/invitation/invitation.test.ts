import { describe, expect, it } from 'vitest';

import {
  INVITATION_TOKEN_PATTERN,
  INVITATION_TTL_MS,
  invitationExpiresAt,
  invitationState,
  isWellFormedInvitationToken,
} from './invitation.ts';

const CREATED = new Date('2026-12-10T09:00:00.000Z');
const EXPIRES = new Date('2026-12-11T09:00:00.000Z');
const at = (offsetMs: number) => new Date(EXPIRES.getTime() + offsetMs);

describe('invitationExpiresAt', () => {
  it('is exactly 24 hours after creation', () => {
    expect(INVITATION_TTL_MS).toBe(86_400_000);
    expect(invitationExpiresAt(CREATED)).toEqual(EXPIRES);
  });

  it('does not change its input', () => {
    const created = new Date(CREATED);
    invitationExpiresAt(created);
    expect(created).toEqual(CREATED);
  });
});

describe('invitationState', () => {
  const open = { expiresAt: EXPIRES, usedAt: null, revokedAt: null };

  it('is usable until the last millisecond', () => {
    expect(invitationState(open, CREATED)).toBe('usable');
    expect(invitationState(open, at(-1))).toBe('usable');
  });

  it('is expired at exactly 24 hours, like the SQL claim `expires_at > now()`', () => {
    expect(invitationState(open, at(0))).toBe('expired');
    expect(invitationState(open, at(1))).toBe('expired');
  });

  it('is used once claimed', () => {
    expect(invitationState({ ...open, usedAt: CREATED }, CREATED)).toBe('used');
  });

  it('is revoked once revoked', () => {
    expect(invitationState({ ...open, revokedAt: CREATED }, CREATED)).toBe('revoked');
  });

  it('ranks revoked over used, used over expired, expired over usable', () => {
    const both = { expiresAt: EXPIRES, usedAt: CREATED, revokedAt: CREATED };
    expect(invitationState(both, CREATED)).toBe('revoked');
    expect(invitationState({ ...both, revokedAt: null }, at(1))).toBe('used');
    expect(invitationState({ ...both, usedAt: null, revokedAt: CREATED }, at(1))).toBe('revoked');
    expect(invitationState(open, at(1))).toBe('expired');
  });
});

describe('isWellFormedInvitationToken', () => {
  // 32 random bytes in base64url without padding.
  const valid = 'A'.repeat(43);

  it('accepts 43 base64url characters', () => {
    expect(isWellFormedInvitationToken(valid)).toBe(true);
    expect(isWellFormedInvitationToken('abcXYZ019_-'.padEnd(43, 'Q'))).toBe(true);
    expect(INVITATION_TOKEN_PATTERN.test(valid)).toBe(true);
  });

  it.each([
    ['42 characters', 'A'.repeat(42)],
    ['44 characters', 'A'.repeat(44)],
    ['the empty string', ''],
    ['padding', `${'A'.repeat(42)}=`],
    ['a plus sign (base64, not base64url)', `${'A'.repeat(42)}+`],
    ['a slash (base64, not base64url)', `${'A'.repeat(42)}/`],
    ['a space', `${'A'.repeat(42)} `],
    ['a trailing line break', `${'A'.repeat(43)}\n`],
    ['a leading line break', `\n${'A'.repeat(43)}`],
    ['a non-ASCII letter', `${'A'.repeat(42)}é`],
    ['a token inside a longer string', `token=${valid}`],
  ])('rejects %s', (_label, value) => {
    expect(isWellFormedInvitationToken(value)).toBe(false);
  });

  it.each([null, undefined, 43, {}, [valid]])('rejects the non-string value %s', (value) => {
    expect(isWellFormedInvitationToken(value)).toBe(false);
  });
});

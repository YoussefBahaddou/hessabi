import { describe, expect, it } from 'vitest';

import {
  counterpartOf,
  isActiveMembership,
  MAX_LEDGER_MEMBERS,
  MEMBER_POSITIONS,
  validateMemberships,
  type LedgerMembership,
} from './membership.ts';

const JOINED = new Date('2026-12-01T10:00:00.000Z');
const LEFT = new Date('2026-12-20T10:00:00.000Z');

function member(
  userId: string,
  position: LedgerMembership['position'],
  leftAt: Date | null = null,
): LedgerMembership {
  return { userId, position, joinedAt: JOINED, leftAt };
}

describe('constants', () => {
  it('has two positions and room for two members', () => {
    expect(MEMBER_POSITIONS).toEqual([1, 2]);
    expect(MAX_LEDGER_MEMBERS).toBe(2);
  });
});

describe('isActiveMembership', () => {
  it('is not active before joining', () => {
    expect(isActiveMembership(member('u1', 1), new Date(JOINED.getTime() - 1))).toBe(false);
  });

  it('is active at the instant of joining', () => {
    expect(isActiveMembership(member('u1', 1), JOINED)).toBe(true);
  });

  it('is active while nobody has left', () => {
    expect(isActiveMembership(member('u1', 1), new Date('2030-01-01T00:00:00.000Z'))).toBe(true);
  });

  it('is active just before leaving and inactive at the instant of leaving', () => {
    const leaving = member('u1', 1, LEFT);
    expect(isActiveMembership(leaving, new Date(LEFT.getTime() - 1))).toBe(true);
    expect(isActiveMembership(leaving, LEFT)).toBe(false);
    expect(isActiveMembership(leaving, new Date(LEFT.getTime() + 1))).toBe(false);
  });
});

describe('counterpartOf', () => {
  const a = member('u1', 1);
  const b = member('u2', 2);

  it('returns the other member, from either side', () => {
    expect(counterpartOf([a, b], 'u1')).toBe(b);
    expect(counterpartOf([a, b], 'u2')).toBe(a);
  });

  it('returns null when the ledger has only the caller', () => {
    expect(counterpartOf([a], 'u1')).toBeNull();
  });

  it('returns null when the other member has left', () => {
    expect(counterpartOf([a, member('u2', 2, LEFT)], 'u1')).toBeNull();
  });

  it('returns null when the caller has left', () => {
    expect(counterpartOf([member('u1', 1, LEFT), b], 'u1')).toBeNull();
  });

  it('returns null for a user who is not a member, and never names the members', () => {
    expect(counterpartOf([a, b], 'stranger')).toBeNull();
  });

  it('returns null for an empty ledger', () => {
    expect(counterpartOf([], 'u1')).toBeNull();
  });
});

describe('validateMemberships', () => {
  it('accepts no member, one member and two members', () => {
    expect(validateMemberships([])).toEqual([]);
    expect(validateMemberships([member('u1', 1)])).toEqual([]);
    expect(validateMemberships([member('u1', 1), member('u2', 2)])).toEqual([]);
  });

  it('refuses a third member', () => {
    const errors = validateMemberships([member('u1', 1), member('u2', 2), member('u3', 1)]);
    expect(errors).toContain('too_many_members');
  });

  it('refuses a duplicate position', () => {
    expect(validateMemberships([member('u1', 1), member('u2', 1)])).toEqual(['duplicate_position']);
  });

  it('refuses a duplicate user', () => {
    expect(validateMemberships([member('u1', 1), member('u1', 2)])).toEqual(['duplicate_user']);
  });

  it('counts a member who has left, because positions are never reused', () => {
    const errors = validateMemberships([member('u1', 1), member('u2', 2, LEFT), member('u3', 2)]);
    expect(errors).toEqual(['too_many_members', 'duplicate_position']);
  });

  it('reports every kind of error once, in a fixed order', () => {
    const errors = validateMemberships([member('u1', 1), member('u1', 1), member('u1', 1)]);
    expect(errors).toEqual(['too_many_members', 'duplicate_position', 'duplicate_user']);
  });
});

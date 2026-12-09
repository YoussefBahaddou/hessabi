import { describe, expect, it } from 'vitest';

import { isLockedOut, LOCKOUT_SCHEDULE, lockedUntil, lockoutSeconds } from './lockout.ts';

const LAST_FAILURE = new Date('2026-12-10T12:00:00.000Z');
const after = (seconds: number) => new Date(LAST_FAILURE.getTime() + seconds * 1000);

describe('LOCKOUT_SCHEDULE', () => {
  it('lists the tiers from the highest threshold down', () => {
    expect(LOCKOUT_SCHEDULE.map((tier) => tier.fromFailures)).toEqual([8, 7, 6, 5]);
    expect(LOCKOUT_SCHEDULE.map((tier) => tier.seconds)).toEqual([3600, 900, 300, 60]);
  });
});

describe('lockoutSeconds', () => {
  it.each([
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
    [5, 60],
    [6, 300],
    [7, 900],
    [8, 3600],
    [9, 3600],
    [20, 3600],
    [1_000_000, 3600],
  ])('%i consecutive failures lock for %i s', (failures, seconds) => {
    expect(lockoutSeconds(failures)).toBe(seconds);
  });

  it.each([-1, -100, Number.NaN])('does not lock for the invalid count %s', (failures) => {
    expect(lockoutSeconds(failures)).toBe(0);
  });
});

describe('lockedUntil', () => {
  it('is null up to 4 failures', () => {
    expect(lockedUntil(LAST_FAILURE, 0)).toBeNull();
    expect(lockedUntil(LAST_FAILURE, 4)).toBeNull();
  });

  it('runs from the last failure', () => {
    expect(lockedUntil(LAST_FAILURE, 5)).toEqual(after(60));
    expect(lockedUntil(LAST_FAILURE, 6)).toEqual(after(300));
    expect(lockedUntil(LAST_FAILURE, 7)).toEqual(after(900));
    expect(lockedUntil(LAST_FAILURE, 8)).toEqual(after(3600));
    expect(lockedUntil(LAST_FAILURE, 20)).toEqual(after(3600));
  });

  it('is null when no failure is recorded', () => {
    expect(lockedUntil(null, 8)).toBeNull();
  });

  it('does not change its input', () => {
    const last = new Date(LAST_FAILURE);
    lockedUntil(last, 5);
    expect(last).toEqual(LAST_FAILURE);
  });
});

describe('isLockedOut', () => {
  it('is never locked up to 4 failures, however recent', () => {
    expect(isLockedOut(LAST_FAILURE, LAST_FAILURE, 4)).toBe(false);
  });

  it('locks from the 5th failure for 60 s, and opens at exactly 60 s', () => {
    expect(isLockedOut(LAST_FAILURE, LAST_FAILURE, 5)).toBe(true);
    expect(isLockedOut(after(59), LAST_FAILURE, 5)).toBe(true);
    expect(isLockedOut(new Date(after(60).getTime() - 1), LAST_FAILURE, 5)).toBe(true);
    expect(isLockedOut(after(60), LAST_FAILURE, 5)).toBe(false);
    expect(isLockedOut(after(61), LAST_FAILURE, 5)).toBe(false);
  });

  it('keeps the 6th failure locked for 5 minutes', () => {
    expect(isLockedOut(after(299), LAST_FAILURE, 6)).toBe(true);
    expect(isLockedOut(after(300), LAST_FAILURE, 6)).toBe(false);
  });

  it('keeps the 7th failure locked for 15 minutes', () => {
    expect(isLockedOut(after(899), LAST_FAILURE, 7)).toBe(true);
    expect(isLockedOut(after(900), LAST_FAILURE, 7)).toBe(false);
  });

  it('keeps the 8th failure and more locked for 60 minutes', () => {
    expect(isLockedOut(after(3599), LAST_FAILURE, 8)).toBe(true);
    expect(isLockedOut(after(3600), LAST_FAILURE, 8)).toBe(false);
    expect(isLockedOut(after(3599), LAST_FAILURE, 20)).toBe(true);
    expect(isLockedOut(after(3600), LAST_FAILURE, 20)).toBe(false);
  });

  it('is not locked without a recorded failure', () => {
    expect(isLockedOut(LAST_FAILURE, null, 8)).toBe(false);
  });

  it('stays locked when the clock reads before the last failure (skew)', () => {
    expect(isLockedOut(after(-10), LAST_FAILURE, 4)).toBe(false);
    expect(isLockedOut(after(-10), LAST_FAILURE, 5)).toBe(true);
  });
});

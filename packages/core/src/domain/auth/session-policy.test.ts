import { describe, expect, it } from 'vitest';

import {
  clampSessionExpiry,
  isFreshAuthentication,
  isPastAbsoluteMax,
  REAUTH_WINDOW_SECONDS,
  SESSION_ABSOLUTE_MAX_SECONDS,
  SESSION_REFRESH_SECONDS,
  SESSION_SLIDING_SECONDS,
} from './session-policy.ts';

const CREATED = new Date('2026-12-01T08:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const plus = (ms: number) => new Date(CREATED.getTime() + ms);
const LIMIT = plus(30 * DAY_MS);

describe('constants', () => {
  it('match the design', () => {
    expect(SESSION_SLIDING_SECONDS).toBe(7 * 86400);
    expect(SESSION_REFRESH_SECONDS).toBe(86400);
    expect(SESSION_ABSOLUTE_MAX_SECONDS).toBe(30 * 86400);
    expect(REAUTH_WINDOW_SECONDS).toBe(600);
  });
});

describe('clampSessionExpiry', () => {
  it('keeps a proposal inside the 30 days', () => {
    const proposal = plus(7 * DAY_MS);
    expect(clampSessionExpiry(CREATED, proposal)).toEqual(proposal);
  });

  it('keeps a proposal of exactly 30 days', () => {
    expect(clampSessionExpiry(CREATED, LIMIT)).toEqual(LIMIT);
  });

  it('cuts a proposal beyond 30 days back to day 30', () => {
    expect(clampSessionExpiry(CREATED, new Date(LIMIT.getTime() + 1))).toEqual(LIMIT);
    expect(clampSessionExpiry(CREATED, plus(60 * DAY_MS))).toEqual(LIMIT);
  });

  it('keeps a proposal in the past', () => {
    const past = plus(-DAY_MS);
    expect(clampSessionExpiry(CREATED, past)).toEqual(past);
  });

  it('clamps the sliding window of an old session', () => {
    // A 29-day-old session used again: the 7-day slide would reach day 36.
    const used = plus(29 * DAY_MS);
    const proposal = new Date(used.getTime() + SESSION_SLIDING_SECONDS * 1000);
    expect(clampSessionExpiry(CREATED, proposal)).toEqual(LIMIT);
  });

  it('returns a new Date and leaves the inputs alone', () => {
    const created = new Date(CREATED);
    const proposal = plus(DAY_MS);
    const result = clampSessionExpiry(created, proposal);
    expect(result).not.toBe(proposal);
    expect(created).toEqual(CREATED);
  });
});

describe('isPastAbsoluteMax', () => {
  it('is false for a new session and just before day 30', () => {
    expect(isPastAbsoluteMax(CREATED, CREATED)).toBe(false);
    expect(isPastAbsoluteMax(CREATED, plus(29 * DAY_MS))).toBe(false);
    expect(isPastAbsoluteMax(CREATED, new Date(LIMIT.getTime() - 1))).toBe(false);
  });

  it('is false at exactly 30 days (at most 30 days)', () => {
    expect(isPastAbsoluteMax(CREATED, LIMIT)).toBe(false);
  });

  it('is true from 1 ms after 30 days', () => {
    expect(isPastAbsoluteMax(CREATED, new Date(LIMIT.getTime() + 1))).toBe(true);
    expect(isPastAbsoluteMax(CREATED, plus(31 * DAY_MS))).toBe(true);
  });
});

describe('isFreshAuthentication', () => {
  it('is fresh at once and at 599 s', () => {
    expect(isFreshAuthentication(CREATED, CREATED)).toBe(true);
    expect(isFreshAuthentication(CREATED, plus(599_000))).toBe(true);
  });

  it('is fresh at exactly 600 s', () => {
    expect(isFreshAuthentication(CREATED, plus(600_000))).toBe(true);
  });

  it('is stale from 1 ms after 600 s', () => {
    expect(isFreshAuthentication(CREATED, plus(600_001))).toBe(false);
    expect(isFreshAuthentication(CREATED, plus(3_600_000))).toBe(false);
  });

  it('treats a session created slightly in the future (clock skew) as fresh', () => {
    expect(isFreshAuthentication(plus(5_000), CREATED)).toBe(true);
  });
});

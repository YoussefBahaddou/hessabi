/**
 * Progressive lockout of the password path, per account (01-CONTEXT §12.8):
 * 1 to 4 consecutive failures → no wait; 5 → 60 s; 6 → 300 s; 7 → 900 s; 8 or more → 3600 s.
 * Listed from the highest threshold down: the first tier that applies wins.
 */
export const LOCKOUT_SCHEDULE = [
  { fromFailures: 8, seconds: 3600 },
  { fromFailures: 7, seconds: 900 },
  { fromFailures: 6, seconds: 300 },
  { fromFailures: 5, seconds: 60 },
] as const;

/** The waiting time after `consecutiveFailures` failed attempts in a row (0 = not locked). */
export function lockoutSeconds(consecutiveFailures: number): number {
  const tier = LOCKOUT_SCHEDULE.find(({ fromFailures }) => consecutiveFailures >= fromFailures);
  return tier === undefined ? 0 : tier.seconds;
}

/**
 * When the lock ends: the wait runs from the last failure. `null` when there is no lock,
 * or when no failure has been recorded.
 */
export function lockedUntil(lastFailureAt: Date | null, consecutiveFailures: number): Date | null {
  const seconds = lockoutSeconds(consecutiveFailures);
  if (lastFailureAt === null || seconds === 0) return null;
  return new Date(lastFailureAt.getTime() + seconds * 1000);
}

/** Locked strictly before the end instant: at `lockedUntil` the account is open again. */
export function isLockedOut(
  now: Date,
  lastFailureAt: Date | null,
  consecutiveFailures: number,
): boolean {
  const until = lockedUntil(lastFailureAt, consecutiveFailures);
  return until !== null && now.getTime() < until.getTime();
}

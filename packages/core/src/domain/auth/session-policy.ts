/** Sliding lifetime of a session: 7 days, renewed on use (01-CONTEXT §12.6). */
export const SESSION_SLIDING_SECONDS = 604800;

/** A session's expiry is pushed forward at most once a day. */
export const SESSION_REFRESH_SECONDS = 86400;

/** Hard limit: 30 days after the session was created, however often it is used. */
export const SESSION_ABSOLUTE_MAX_SECONDS = 2592000;

/** Factor changes need a sign-in less than 10 minutes old (01-CONTEXT §12.7). */
export const REAUTH_WINDOW_SECONDS = 600;

function absoluteLimit(createdAt: Date): Date {
  return new Date(createdAt.getTime() + SESSION_ABSOLUTE_MAX_SECONDS * 1000);
}

/** The earlier of the proposed expiry and `createdAt` + 30 days. Never returns the input. */
export function clampSessionExpiry(createdAt: Date, proposedExpiresAt: Date): Date {
  const limit = absoluteLimit(createdAt);
  return new Date(Math.min(proposedExpiresAt.getTime(), limit.getTime()));
}

/**
 * True once the session is older than 30 days. A session of exactly 30 days is still inside
 * the limit ("at most 30 days"), the same instant at which `clampSessionExpiry` ends it.
 */
export function isPastAbsoluteMax(createdAt: Date, now: Date): boolean {
  return now.getTime() > absoluteLimit(createdAt).getTime();
}

/** True when the sign-in is at most 600 s old (inclusive). */
export function isFreshAuthentication(sessionCreatedAt: Date, now: Date): boolean {
  return now.getTime() - sessionCreatedAt.getTime() <= REAUTH_WINDOW_SECONDS * 1000;
}

/** An invitation is valid for 24 hours (01-CONTEXT §12.3). */
export const INVITATION_TTL_MS = 24 * 60 * 60 * 1000;

export type InvitationState = 'usable' | 'expired' | 'used' | 'revoked';

export type InvitationTimes = {
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
};

export function invitationExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + INVITATION_TTL_MS);
}

/**
 * Precedence: revoked, then used, then expired, then usable.
 *
 * It matches the atomic claim in the database, `expires_at > now()`: at the exact expiry
 * instant the invitation is already expired.
 */
export function invitationState(invitation: InvitationTimes, now: Date): InvitationState {
  if (invitation.revokedAt !== null) return 'revoked';
  if (invitation.usedAt !== null) return 'used';
  if (invitation.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'usable';
}

/** 32 random bytes, base64url without padding: always 43 characters. */
export const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Shape check only, done before any hashing or database lookup. It proves nothing else. */
export function isWellFormedInvitationToken(value: unknown): boolean {
  return typeof value === 'string' && INVITATION_TOKEN_PATTERN.test(value);
}

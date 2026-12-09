// Application ports (types only)
export type { BreachChecker } from './application/ports/breach-checker.ts';
export type { Clock } from './application/ports/clock.ts';
export type { MailMessage, MailResult, Mailer } from './application/ports/mailer.ts';

// Domain: identity
export { isPlausibleEmail, normalizeEmail } from './domain/identity/email.ts';
export { DEFAULT_LOCALE, isLocale, LOCALES } from './domain/identity/locale.ts';
export type { Locale } from './domain/identity/locale.ts';

// Domain: membership
export {
  counterpartOf,
  isActiveMembership,
  MAX_LEDGER_MEMBERS,
  MEMBER_POSITIONS,
  validateMemberships,
} from './domain/membership/membership.ts';
export type {
  LedgerMembership,
  MemberPosition,
  MembershipError,
} from './domain/membership/membership.ts';

// Domain: invitation
export {
  INVITATION_TOKEN_PATTERN,
  INVITATION_TTL_MS,
  invitationExpiresAt,
  invitationState,
  isWellFormedInvitationToken,
} from './domain/invitation/invitation.ts';
export type { InvitationState, InvitationTimes } from './domain/invitation/invitation.ts';

// Domain: authentication policies
export {
  isLockedOut,
  LOCKOUT_SCHEDULE,
  lockedUntil,
  lockoutSeconds,
} from './domain/auth/lockout.ts';
export {
  checkPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from './domain/auth/password-policy.ts';
export type {
  PasswordCheck,
  PasswordContext,
  PasswordRejection,
} from './domain/auth/password-policy.ts';
export { RECOVERY_CODE_COUNT } from './domain/auth/recovery-codes.ts';
export {
  clampSessionExpiry,
  isFreshAuthentication,
  isPastAbsoluteMax,
  REAUTH_WINDOW_SECONDS,
  SESSION_ABSOLUTE_MAX_SECONDS,
  SESSION_REFRESH_SECONDS,
  SESSION_SLIDING_SECONDS,
} from './domain/auth/session-policy.ts';

// Domain: security journal
export { describeUserAgent } from './domain/security/device-label.ts';
export { ipPrefix } from './domain/security/ip-prefix.ts';
export {
  isSecurityEventMethod,
  isSecurityEventType,
  SECURITY_EVENT_METHODS,
  SECURITY_EVENT_TYPES,
} from './domain/security/security-events.ts';
export type { SecurityEventMethod, SecurityEventType } from './domain/security/security-events.ts';

// Shared
export { assertNever } from './shared/assert-never.ts';

/**
 * The security-journal vocabulary (01-CONTEXT §12.9). The database CHECK constraint on
 * `security_event.type` must list exactly these values, in this order; a test checks it.
 * `EXPORT_CREATED` (Lot 3) and `INTEGRITY_CHECK_FAILED` (Lot 2) are reserved now, so that
 * no migration is needed later.
 */
export const SECURITY_EVENT_TYPES = [
  // Sign-in
  'SIGN_IN_SUCCEEDED',
  'SIGN_IN_FAILED',
  'SIGN_IN_LOCKED',
  'SECOND_FACTOR_FAILED',
  'NEW_DEVICE',
  // Factors
  'PASSKEY_ADDED',
  'PASSKEY_REMOVED',
  'TOTP_ENABLED',
  'TOTP_RESET',
  'RECOVERY_CODE_USED',
  'RECOVERY_CODES_REGENERATED',
  'PASSWORD_CHANGED',
  // Sessions
  'SESSION_REVOKED',
  'ALL_SESSIONS_REVOKED',
  'SIGNED_OUT',
  // Account lifecycle
  'INVITATION_SENT',
  'INVITATION_ACCEPTED',
  'ENROLLMENT_COMPLETED',
  'ACCOUNT_RESET',
  // Later lots
  'EXPORT_CREATED',
  'INTEGRITY_CHECK_FAILED',
] as const;

export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

/** How a sign-in or an action was authenticated. */
export const SECURITY_EVENT_METHODS = [
  'PASSKEY',
  'PASSWORD',
  'PASSWORD_TOTP',
  'PASSWORD_RECOVERY_CODE',
  'INVITATION',
] as const;

export type SecurityEventMethod = (typeof SECURITY_EVENT_METHODS)[number];

export function isSecurityEventType(value: unknown): value is SecurityEventType {
  return typeof value === 'string' && (SECURITY_EVENT_TYPES as readonly string[]).includes(value);
}

export function isSecurityEventMethod(value: unknown): value is SecurityEventMethod {
  return typeof value === 'string' && (SECURITY_EVENT_METHODS as readonly string[]).includes(value);
}

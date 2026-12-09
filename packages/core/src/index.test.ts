import { describe, expect, it } from 'vitest';

import * as core from './index.ts';

describe('public surface of @hessabi/core', () => {
  it('exports every Lot 1 runtime name', () => {
    expect(Object.keys(core).sort()).toEqual(
      [
        'DEFAULT_LOCALE',
        'INVITATION_TOKEN_PATTERN',
        'INVITATION_TTL_MS',
        'LOCALES',
        'LOCKOUT_SCHEDULE',
        'MAX_LEDGER_MEMBERS',
        'MEMBER_POSITIONS',
        'PASSWORD_MAX_LENGTH',
        'PASSWORD_MIN_LENGTH',
        'REAUTH_WINDOW_SECONDS',
        'RECOVERY_CODE_COUNT',
        'SECURITY_EVENT_METHODS',
        'SECURITY_EVENT_TYPES',
        'SESSION_ABSOLUTE_MAX_SECONDS',
        'SESSION_REFRESH_SECONDS',
        'SESSION_SLIDING_SECONDS',
        'assertNever',
        'checkPassword',
        'clampSessionExpiry',
        'counterpartOf',
        'describeUserAgent',
        'invitationExpiresAt',
        'invitationState',
        'ipPrefix',
        'isActiveMembership',
        'isFreshAuthentication',
        'isLocale',
        'isLockedOut',
        'isPastAbsoluteMax',
        'isPlausibleEmail',
        'isSecurityEventMethod',
        'isSecurityEventType',
        'isWellFormedInvitationToken',
        'lockedUntil',
        'lockoutSeconds',
        'normalizeEmail',
        'validateMemberships',
      ].sort(),
    );
  });

  it('wires the policies together', () => {
    expect(core.SECURITY_EVENT_TYPES).toHaveLength(21);
    expect(core.ipPrefix('203.0.113.9')).toBe('203.0.113.0/24');
  });
});

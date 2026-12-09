import { describe, expect, it } from 'vitest';

import {
  isSecurityEventMethod,
  isSecurityEventType,
  SECURITY_EVENT_METHODS,
  SECURITY_EVENT_TYPES,
} from './security-events.ts';

describe('SECURITY_EVENT_TYPES', () => {
  it('lists the 21 types of 01-CONTEXT §12.9, in that order', () => {
    expect([...SECURITY_EVENT_TYPES]).toEqual([
      'SIGN_IN_SUCCEEDED',
      'SIGN_IN_FAILED',
      'SIGN_IN_LOCKED',
      'SECOND_FACTOR_FAILED',
      'NEW_DEVICE',
      'PASSKEY_ADDED',
      'PASSKEY_REMOVED',
      'TOTP_ENABLED',
      'TOTP_RESET',
      'RECOVERY_CODE_USED',
      'RECOVERY_CODES_REGENERATED',
      'PASSWORD_CHANGED',
      'SESSION_REVOKED',
      'ALL_SESSIONS_REVOKED',
      'SIGNED_OUT',
      'INVITATION_SENT',
      'INVITATION_ACCEPTED',
      'ENROLLMENT_COMPLETED',
      'ACCOUNT_RESET',
      'EXPORT_CREATED',
      'INTEGRITY_CHECK_FAILED',
    ]);
    expect(SECURITY_EVENT_TYPES).toHaveLength(21);
  });

  it('has no duplicate and only upper-case snake-case names (safe in a SQL CHECK list)', () => {
    expect(new Set(SECURITY_EVENT_TYPES).size).toBe(SECURITY_EVENT_TYPES.length);
    for (const type of SECURITY_EVENT_TYPES) expect(type).toMatch(/^[A-Z]+(?:_[A-Z]+)*$/);
  });
});

describe('SECURITY_EVENT_METHODS', () => {
  it('lists the 5 methods, in order', () => {
    expect([...SECURITY_EVENT_METHODS]).toEqual([
      'PASSKEY',
      'PASSWORD',
      'PASSWORD_TOTP',
      'PASSWORD_RECOVERY_CODE',
      'INVITATION',
    ]);
  });
});

describe('isSecurityEventType', () => {
  it.each(SECURITY_EVENT_TYPES)('accepts %s', (type) => {
    expect(isSecurityEventType(type)).toBe(true);
  });

  it.each(['sign_in_succeeded', 'SIGN_IN', ' SIGNED_OUT', 'PASSKEY', ''])('rejects %j', (value) => {
    expect(isSecurityEventType(value)).toBe(false);
  });

  it.each([null, undefined, 1, {}, ['SIGNED_OUT']])('rejects the non-string value %s', (value) => {
    expect(isSecurityEventType(value)).toBe(false);
  });
});

describe('isSecurityEventMethod', () => {
  it.each(SECURITY_EVENT_METHODS)('accepts %s', (method) => {
    expect(isSecurityEventMethod(method)).toBe(true);
  });

  it.each(['passkey', 'TOTP', 'SIGNED_OUT', ''])('rejects %j', (value) => {
    expect(isSecurityEventMethod(value)).toBe(false);
  });

  it.each([null, undefined, 1, {}, ['PASSKEY']])('rejects the non-string value %s', (value) => {
    expect(isSecurityEventMethod(value)).toBe(false);
  });
});

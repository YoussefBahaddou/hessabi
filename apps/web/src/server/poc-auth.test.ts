import { describe, expect, it } from 'vitest';

import { authorizePocRequest } from './poc-auth';

// Obviously fake.
const SECRET = 'FAKE-POC-SECRET-0123456789';

const NOT_FOUND = { allowed: false, status: 404 };
const UNAUTHORIZED = { allowed: false, status: 401 };

describe('authorizePocRequest: disabled', () => {
  it.each([undefined, '', 'false', 'TRUE', 'True', '1', 'yes', ' true', 'true '])(
    'answers 404 when EMAIL_POC_ENABLED is %j, even with the right token',
    (enabled) => {
      expect(
        authorizePocRequest({ enabled, secret: SECRET, authorizationHeader: `Bearer ${SECRET}` }),
      ).toEqual(NOT_FOUND);
    },
  );

  it('answers 404 (not 401) when disabled and no token is sent, so nothing is revealed', () => {
    expect(
      authorizePocRequest({ enabled: undefined, secret: SECRET, authorizationHeader: null }),
    ).toEqual(NOT_FOUND);
  });
});

describe('authorizePocRequest: enabled', () => {
  const enabled = 'true';

  it('allows the right bearer token', () => {
    expect(
      authorizePocRequest({ enabled, secret: SECRET, authorizationHeader: `Bearer ${SECRET}` }),
    ).toEqual({ allowed: true });
  });

  it('accepts a differently cased scheme', () => {
    expect(
      authorizePocRequest({ enabled, secret: SECRET, authorizationHeader: `bearer ${SECRET}` }),
    ).toEqual({ allowed: true });
  });

  it('answers 401 when the header is missing', () => {
    expect(authorizePocRequest({ enabled, secret: SECRET, authorizationHeader: null })).toEqual(
      UNAUTHORIZED,
    );
  });

  it('answers 401 when the header is empty', () => {
    expect(authorizePocRequest({ enabled, secret: SECRET, authorizationHeader: '' })).toEqual(
      UNAUTHORIZED,
    );
  });

  it.each([
    ['a wrong token', 'Bearer FAKE-POC-SECRET-WRONG'],
    ['a prefix of the secret', `Bearer ${SECRET.slice(0, -1)}`],
    ['the secret with a suffix', `Bearer ${SECRET}x`],
    ['a much longer token', `Bearer ${SECRET.repeat(50)}`],
    ['a single character', 'Bearer x'],
    ['the secret without a scheme', SECRET],
    ['another scheme', `Basic ${SECRET}`],
    ['a scheme with no token', 'Bearer'],
    ['a scheme with an empty token', 'Bearer '],
    ['two tokens', `Bearer ${SECRET} extra`],
  ])('answers 401 for %s', (_label, authorizationHeader) => {
    expect(authorizePocRequest({ enabled, secret: SECRET, authorizationHeader })).toEqual(
      UNAUTHORIZED,
    );
  });

  it('does not throw on tokens of any length', () => {
    for (const length of [1, 2, 31, 32, 33, 64, 10_000]) {
      const authorizationHeader = `Bearer ${'a'.repeat(length)}`;
      expect(() =>
        authorizePocRequest({ enabled, secret: SECRET, authorizationHeader }),
      ).not.toThrow();
    }
  });

  it.each([undefined, ''])('fails closed when the secret is %j', (secret) => {
    for (const authorizationHeader of [null, 'Bearer ', 'Bearer x', `Bearer ${SECRET}`]) {
      expect(authorizePocRequest({ enabled, secret, authorizationHeader })).toEqual(UNAUTHORIZED);
    }
  });
});

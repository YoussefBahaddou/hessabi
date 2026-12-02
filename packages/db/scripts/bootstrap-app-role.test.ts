import { describe, expect, it } from 'vitest';

import {
  type RoleReport,
  assertStrongPassword,
  describeError,
  passwordStatement,
  roleProblems,
} from './bootstrap-app-role.ts';

describe('describeError', () => {
  const sysError = (code: string, message: string): Error =>
    Object.assign(new Error(message), { code });

  it('describes every inner error of an AggregateError (localhost: IPv6 + IPv4)', () => {
    const error = new AggregateError([
      sysError('ECONNREFUSED', 'connect ECONNREFUSED ::1:5432'),
      sysError('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:5432'),
    ]);
    expect(error.message).toBe('');
    expect(describeError(error)).toBe(
      'connect ECONNREFUSED ::1:5432; connect ECONNREFUSED 127.0.0.1:5432',
    );
  });

  it('adds the code (SQLSTATE) when the message lacks it', () => {
    expect(describeError(sysError('42501', 'permission denied to create role'))).toBe(
      '[42501] permission denied to create role',
    );
    expect(describeError(sysError('ECONNRESET', ''))).toBe('ECONNRESET');
    expect(describeError(new Error('plain'))).toBe('plain');
    expect(describeError('not an error')).toBe('unknown error');
  });
});

const GOOD = '0123456789abcdef0123456789abcdef'; // 32 hex characters (test value, not a secret)

describe('assertStrongPassword', () => {
  it('accepts 32 or more lowercase hex characters', () => {
    expect(assertStrongPassword(GOOD)).toBe(GOOD);
    expect(assertStrongPassword(GOOD + GOOD)).toBe(GOOD + GOOD);
  });

  it('rejects a missing or empty value', () => {
    expect(() => assertStrongPassword(undefined)).toThrow('is not set');
    expect(() => assertStrongPassword('')).toThrow('is not set');
  });

  it('rejects fewer than 32 characters', () => {
    expect(() => assertStrongPassword(GOOD.slice(1))).toThrow('at least 32');
  });

  it('rejects anything that is not lowercase hex', () => {
    for (const bad of [GOOD.toUpperCase(), `${GOOD}g`, `${GOOD} `, `${GOOD}'`, `${GOOD}é`]) {
      expect(() => assertStrongPassword(bad)).toThrow('hexadecimal');
    }
  });

  it('never echoes the rejected value', () => {
    for (const secret of [`${GOOD}XYZ`, 'abc123']) {
      let message = '';
      try {
        assertStrongPassword(secret);
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).not.toBe('');
      expect(message).not.toContain(secret);
    }
  });
});

// --- Password statement (ADR-0008) ---------------------------------------------------------

describe('passwordStatement', () => {
  it('creates a missing role with LOGIN and the quoted plaintext password, nothing else', () => {
    expect(passwordStatement(false, GOOD)).toBe(
      `CREATE ROLE "hessabi_app" WITH LOGIN PASSWORD '${GOOD}'`,
    );
  });

  it('only resets the password of an existing role (idempotent re-run)', () => {
    expect(passwordStatement(true, GOOD)).toBe(
      `ALTER ROLE "hessabi_app" WITH LOGIN PASSWORD '${GOOD}'`,
    );
  });

  it('never sends a pre-hashed verifier (Neon rejects them)', () => {
    expect(passwordStatement(false, GOOD)).not.toMatch(/SCRAM-SHA-256|md5/);
  });
});

// --- Role checks ---------------------------------------------------------------------------

const SAFE: RoleReport = {
  rolname: 'hessabi_app',
  rolcanlogin: true,
  rolsuper: false,
  rolbypassrls: false,
  rolcreaterole: false,
  rolcreatedb: false,
  rolreplication: false,
  neon_superuser_member: false,
  member_of: [],
};

describe('roleProblems', () => {
  it('accepts a login role without privileges or memberships', () => {
    expect(roleProblems(SAFE)).toEqual([]);
  });

  it('flags every dangerous attribute and membership', () => {
    expect(
      roleProblems({
        ...SAFE,
        rolcanlogin: false,
        rolsuper: true,
        rolbypassrls: true,
        rolcreaterole: true,
        rolcreatedb: true,
        rolreplication: true,
        neon_superuser_member: true,
        member_of: ['neon_superuser'],
      }),
    ).toHaveLength(8);
  });
});

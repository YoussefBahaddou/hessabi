import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import {
  type RoleReport,
  assertStrongPassword,
  describeError,
  roleProblems,
  scramSha256Verifier,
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

// --- SCRAM-SHA-256 verifier --------------------------------------------------------------

type SaslSession = { clientNonce: string; response: string };
type SaslModule = {
  startSession(mechanisms: string[]): SaslSession;
  continueSession(session: SaslSession, password: string, serverData: string): Promise<void>;
  finalizeSession(session: SaslSession, serverData: string): void;
};
// node-postgres' own SCRAM client: an implementation independent of the code under test.
const sasl = createRequire(import.meta.url)('pg/lib/crypto/sasl.js') as SaslModule;

/** PostgreSQL's server-side check (auth-scram.c, verify_client_proof) against `verifier`. */
async function serverAccepts(verifier: string, password: string): Promise<boolean> {
  const match = /^SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):(.+)$/.exec(verifier);
  if (match === null) throw new Error('malformed verifier');
  const [, iterations = '', salt = '', storedB64 = '', serverB64 = ''] = match;
  const storedKey = Buffer.from(storedB64, 'base64');

  const session = sasl.startSession(['SCRAM-SHA-256']);
  const serverFirst = `r=${session.clientNonce}srvnonce,s=${salt},i=${iterations}`;
  await sasl.continueSession(session, password, serverFirst);

  const [withoutProof = '', proofB64 = ''] = session.response.split(',p=');
  const authMessage = `n=*,r=${session.clientNonce},${serverFirst},${withoutProof}`;
  const clientSignature = createHmac('sha256', storedKey).update(authMessage).digest();
  const proof = Buffer.from(proofB64, 'base64');
  const clientKey = Buffer.from(proof.map((byte, i) => byte ^ (clientSignature[i] ?? 0)));
  const ok = timingSafeEqual(createHash('sha256').update(clientKey).digest(), storedKey);
  if (ok) {
    const serverSignature = createHmac('sha256', Buffer.from(serverB64, 'base64'))
      .update(authMessage)
      .digest('base64');
    sasl.finalizeSession(session, `v=${serverSignature}`); // throws if the client disagrees
  }
  return ok;
}

describe('scramSha256Verifier', () => {
  it('has the PostgreSQL format and never contains the password', () => {
    const verifier = scramSha256Verifier(GOOD);
    expect(verifier).toMatch(
      /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$/,
    );
    expect(verifier).not.toContain(GOOD);
  });

  it('is deterministic for a given salt and random otherwise', () => {
    const salt = Buffer.alloc(16, 7);
    expect(scramSha256Verifier(GOOD, salt)).toBe(scramSha256Verifier(GOOD, salt));
    expect(scramSha256Verifier(GOOD)).not.toBe(scramSha256Verifier(GOOD));
  });

  it('authenticates the right password through node-postgres SCRAM, and only that one', async () => {
    const verifier = scramSha256Verifier(GOOD);
    await expect(serverAccepts(verifier, GOOD)).resolves.toBe(true);
    await expect(serverAccepts(verifier, GOOD.replace('0', '1'))).resolves.toBe(false);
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

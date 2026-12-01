// Creates or updates the least-privilege runtime role `hessabi_app` (ADR-0004).
//
// Run by Node 26 type stripping (erasable TypeScript only):
//   pnpm --filter @hessabi/db run bootstrap:app-role
//
// Inputs come from the ENVIRONMENT ONLY, never from arguments:
//   MIGRATOR_DATABASE_URL  direct (unpooled) URL of the owner role hessabi_migrator
//   APP_ROLE_PASSWORD      the new hessabi_app password: >= 32 lowercase hex characters
//
// Idempotent: running it again only resets the password and re-applies the grants.
// It never prints a URL or a password. It prints only the role's attributes and
// fails (rolling everything back) if the role could bypass least privilege.
//
// The password is sent as a SCRAM-SHA-256 verifier computed here (as psql's
// \password does), so the plaintext never reaches server logs or pg_stat_statements.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import pg from 'pg';

export const APP_ROLE = 'hessabi_app';
export const EXPECTED_DATABASE = 'hessabi';
export const MIN_PASSWORD_LENGTH = 32;
/** PostgreSQL's default `scram_iterations`. */
export const SCRAM_ITERATIONS = 4096;

/**
 * Checks the runtime-role password and returns it. Error messages never contain the value.
 * Rule: at least 32 characters, lowercase hexadecimal only (128+ bits from a CSPRNG, T13).
 */
export function assertStrongPassword(value: string | undefined): string {
  if (value === undefined || value === '') {
    throw new Error('APP_ROLE_PASSWORD is not set.');
  }
  if (value.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`APP_ROLE_PASSWORD must have at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (!/^[0-9a-f]+$/.test(value)) {
    throw new Error(
      'APP_ROLE_PASSWORD must contain only lowercase hexadecimal characters [0-9a-f].',
    );
  }
  return value;
}

/**
 * Builds a PostgreSQL SCRAM-SHA-256 password verifier (RFC 5802 / RFC 7677):
 * `SCRAM-SHA-256$<iterations>:<salt>$<StoredKey>:<ServerKey>` (base64 parts).
 * The password must already be ASCII (hex), so SASLprep leaves it unchanged.
 */
export function scramSha256Verifier(
  password: string,
  salt: Buffer = randomBytes(16),
  iterations: number = SCRAM_ITERATIONS,
): string {
  const saltedPassword = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', saltedPassword).update('Server Key').digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

export type RoleReport = {
  rolname: string;
  rolcanlogin: boolean;
  rolsuper: boolean;
  rolbypassrls: boolean;
  rolcreaterole: boolean;
  rolcreatedb: boolean;
  rolreplication: boolean;
  neon_superuser_member: boolean;
  member_of: string[];
};

/** Returns the reasons why the role is NOT least-privilege (empty array = safe). */
export function roleProblems(report: RoleReport): string[] {
  const problems: string[] = [];
  if (!report.rolcanlogin) problems.push('cannot log in');
  if (report.rolsuper) problems.push('is SUPERUSER');
  if (report.rolbypassrls) problems.push('has BYPASSRLS');
  if (report.rolcreaterole) problems.push('has CREATEROLE');
  if (report.rolcreatedb) problems.push('has CREATEDB');
  if (report.rolreplication) problems.push('has REPLICATION');
  if (report.neon_superuser_member) problems.push('is a member of neon_superuser');
  if (report.member_of.length > 0) problems.push(`is a member of: ${report.member_of.join(', ')}`);
  return problems;
}

const REPORT_SQL = `
SELECT r.rolname,
       r.rolcanlogin,
       r.rolsuper,
       r.rolbypassrls,
       r.rolcreaterole,
       r.rolcreatedb,
       r.rolreplication,
       COALESCE(pg_has_role(r.oid, (SELECT oid FROM pg_roles WHERE rolname = 'neon_superuser'), 'MEMBER'), false)
         AS neon_superuser_member,
       ARRAY(SELECT g.rolname::text
               FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid
              WHERE m.member = r.oid
              ORDER BY 1) AS member_of
  FROM pg_roles r
 WHERE r.rolname = $1`;

async function main(): Promise<void> {
  const url = process.env['MIGRATOR_DATABASE_URL'];
  if (url === undefined || url === '') {
    throw new Error('MIGRATOR_DATABASE_URL is not set.');
  }
  const verifier = scramSha256Verifier(assertStrongPassword(process.env['APP_ROLE_PASSWORD']));

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const who = await client.query<{ db: string; usr: string }>(
      'SELECT current_database() AS db, current_user AS usr',
    );
    const db = who.rows[0]?.db;
    if (db !== EXPECTED_DATABASE) {
      throw new Error(`Connected to database "${String(db)}", expected "${EXPECTED_DATABASE}".`);
    }

    await client.query('BEGIN');
    const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
    if (exists.rowCount === 0) {
      // Defaults: NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS.
      await client.query(`CREATE ROLE ${client.escapeIdentifier(APP_ROLE)} WITH LOGIN`);
    }
    await client.query(
      `ALTER ROLE ${client.escapeIdentifier(APP_ROLE)} WITH LOGIN PASSWORD ${client.escapeLiteral(verifier)}`,
    );
    await client.query(`REVOKE ALL ON DATABASE ${EXPECTED_DATABASE} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${EXPECTED_DATABASE} TO ${APP_ROLE}`);

    const result = await client.query<RoleReport>(REPORT_SQL, [APP_ROLE]);
    const report = result.rows[0];
    if (report === undefined) {
      throw new Error(`Role ${APP_ROLE} was not found after creation.`);
    }
    const problems = roleProblems(report);
    if (problems.length > 0) {
      throw new Error(
        `Role ${APP_ROLE} is not least-privilege (${problems.join('; ')}). ` +
          'Nothing was changed. Drop the role and run this script again (ADR-0004).',
      );
    }
    await client.query('COMMIT');

    process.stdout.write(
      [
        `${exists.rowCount === 0 ? 'Created' : 'Updated'} role on database "${EXPECTED_DATABASE}" (as ${who.rows[0]?.usr ?? '?'}):`,
        `  rolname=${report.rolname}`,
        `  rolcanlogin=${String(report.rolcanlogin)}`,
        `  rolsuper=${String(report.rolsuper)}`,
        `  rolbypassrls=${String(report.rolbypassrls)}`,
        `  neon_superuser_member=${String(report.neon_superuser_member)}`,
        `  member_of=[${report.member_of.join(', ')}]`,
        'OK: hessabi_app is least-privilege.',
        '',
      ].join('\n'),
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

/**
 * One-line description of a failure: message and code only, never the whole error object
 * (it may hold connection parameters). Messages from this script, from Node's network
 * layer and from PostgreSQL contain neither the URL nor the password.
 * `localhost` connection failures arrive as an AggregateError (IPv6 + IPv4) whose own
 * message is empty, so its inner errors are described instead.
 */
export function describeError(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) {
    return error.errors.map(describeError).join('; ');
  }
  if (!(error instanceof Error)) {
    return 'unknown error';
  }
  const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
  if (error.message === '') {
    return code === '' ? error.name : code;
  }
  return code === '' || error.message.includes(code) ? error.message : `[${code}] ${error.message}`;
}

// Run only when executed directly (not when imported by the unit test).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error: unknown) => {
    console.error(`bootstrap-app-role failed: ${describeError(error)}`);
    process.exitCode = 1;
  });
}

// Guards the hand-written parts of the SQL files (ADR-0004). Real execution against
// PostgreSQL 18 is covered by the integration test (T14) and CI (T19).
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const baseline = read('../prisma/migrations/0001_baseline/migration.sql');
const ciBootstrap = read('../sql/ci-bootstrap.sql');

/** SQL statements without comments, whitespace-normalised. */
const statements = (sql: string): string[] =>
  sql
    .replace(/--.*$/gm, '')
    .split(';')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s !== '');

describe('0001_baseline/migration.sql', () => {
  const sql = statements(baseline);

  it('creates only the technical app_meta table', () => {
    expect(sql.filter((s) => s.startsWith('CREATE TABLE'))).toEqual([
      expect.stringMatching(/^CREATE TABLE "app_meta" \(/) as unknown,
    ]);
  });

  it('grants the runtime role least privilege, and nothing to PUBLIC', () => {
    expect(sql).toEqual(
      expect.arrayContaining([
        'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
        'GRANT USAGE ON SCHEMA public TO hessabi_app',
        'GRANT SELECT ON TABLE app_meta TO hessabi_app',
        'ALTER DEFAULT PRIVILEGES FOR ROLE hessabi_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hessabi_app',
        'ALTER DEFAULT PRIVILEGES FOR ROLE hessabi_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO hessabi_app',
      ]),
    );
    const grants = sql.filter((s) => s.startsWith('GRANT') || s.startsWith('ALTER DEFAULT'));
    expect(grants.every((s) => s.endsWith('TO hessabi_app'))).toBe(true);
    expect(baseline).not.toMatch(/\b(ALL PRIVILEGES|TRUNCATE|BYPASSRLS|SUPERUSER|CREATE ROLE)\b/i);
  });

  it('seeds the baseline marker', () => {
    expect(sql).toContain("INSERT INTO app_meta (key, value) VALUES ('schema_baseline', '0001')");
  });

  it('has no Lot 2 objects yet (RLS policies, triggers, functions)', () => {
    expect(baseline).not.toMatch(
      /\b(CREATE POLICY|ENABLE ROW LEVEL SECURITY|CREATE TRIGGER|CREATE FUNCTION)\b/i,
    );
  });

  it('uses LF line endings (Prisma checksums the file)', () => {
    expect(baseline).not.toContain('\r');
  });
});

describe('sql/ci-bootstrap.sql', () => {
  it('creates a non-superuser migrator that owns database hessabi, and no app role', () => {
    const sql = statements(ciBootstrap);
    expect(sql).toEqual([
      "CREATE ROLE hessabi_migrator LOGIN PASSWORD 'ci-migrator' NOSUPERUSER CREATEDB CREATEROLE",
      'CREATE DATABASE hessabi OWNER hessabi_migrator',
    ]);
  });
});

// Privilege integration test (ADR-0004). It connects with `pg` as the least-privilege
// runtime role (`hessabi_app`) and checks what that role can and cannot do.
//
// Skipped unless both TEST_* URLs are set: locally they are usually absent; CI (T19)
// sets them for a throwaway `postgres:18` service. Run it with `pnpm --filter @hessabi/db run test:int`.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;

// SQLSTATE 42501 = insufficient_privilege.
const INSUFFICIENT_PRIVILEGE = '42501';

describe.skipIf(!appUrl || !migratorUrl)('hessabi_app privileges', () => {
  let app: pg.Client;
  let migrator: pg.Client;

  beforeAll(async () => {
    app = new pg.Client({ connectionString: appUrl });
    migrator = new pg.Client({ connectionString: migratorUrl });
    await app.connect();
    await migrator.connect();
  });

  afterAll(async () => {
    await app.end();
    await migrator.end();
  });

  it('(a) reads the schema baseline marker from app_meta', async () => {
    const result = await app.query<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = 'schema_baseline'",
    );
    expect(result.rows).toEqual([{ value: '0001' }]);
  });

  it('(b) cannot create a table', async () => {
    await expect(app.query('CREATE TABLE probe(id int)')).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });

  it('(c) cannot insert into app_meta', async () => {
    await expect(
      app.query("INSERT INTO app_meta (key, value) VALUES ('probe', 'x')"),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });

  it('(d) is neither a superuser nor able to bypass row-level security', async () => {
    const result = await app.query<{ rolbypassrls: boolean; rolsuper: boolean }>(
      'SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user',
    );
    expect(result.rows).toEqual([{ rolbypassrls: false, rolsuper: false }]);
  });

  it('left nothing behind: no probe table and no probe row (checked as the owner)', async () => {
    const table = await migrator.query<{ probe: string | null }>(
      "SELECT to_regclass('public.probe') AS probe",
    );
    expect(table.rows).toEqual([{ probe: null }]);
    const rows = await migrator.query("SELECT 1 FROM app_meta WHERE key = 'probe'");
    expect(rows.rowCount).toBe(0);
  });
});

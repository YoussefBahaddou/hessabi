# ADR-0008: Send the runtime-role password in plaintext, as Neon requires

- Status: Accepted
- Date: 2026-12-02

## Context

- [ADR-0004](0004-database-neon-roles-prisma-migrations.md) decided that `scripts/bootstrap-app-role.ts` sends the `hessabi_app` password as a **SCRAM-SHA-256 verifier computed by the script** (`ALTER ROLE … PASSWORD 'SCRAM-SHA-256$4096:…'`), so that the plaintext never reaches the server, its logs or `pg_stat_statements`. That works on vanilla PostgreSQL 18, where it was rehearsed.
- **Neon rejects it.** On 2026-12-02 (T13, branch `dev`), the first run failed with SQLSTATE `XX000`: `Received HTTP code 400 from control plane: {"error":"Neon only supports being given plaintext passwords"}`. Neon intercepts role DDL and forwards it to its control plane, which accepts only plaintext passwords. The migrator's own login worked, so the URL and credentials were not the cause. The transaction was rolled back.
- The T12 rehearsal could not catch this, because it ran on vanilla PostgreSQL and not on Neon.

## Decision

This ADR supersedes **only** the bullet of ADR-0004 that says the password is sent as a client-computed SCRAM-SHA-256 verifier. Every other part of ADR-0004 stands.

- The bootstrap script sends the password **in plaintext, quoted with `pg.escapeLiteral`**, which is what the original T12 plan described. The password is lowercase hex only (validated first), so quoting cannot be bypassed.
- The password is set in **one statement**: `CREATE ROLE "hessabi_app" WITH LOGIN PASSWORD '…'` when the role is missing, `ALTER ROLE "hessabi_app" WITH LOGIN PASSWORD '…'` otherwise. So Neon never sees a password-less login role.
- PostgreSQL still stores the password hashed (`password_encryption = scram-sha-256`; verified: `rolpassword LIKE 'SCRAM-SHA-256$%'` is true after a run).
- Everything else is unchanged: environment-only inputs, the ≥ 32 lowercase-hex rule, the `current_database()` check, the single transaction, the fail-closed least-privilege check and rollback, and output limited to role attributes.

## Consequences

### Positive

- The script works on Neon, and the same code path still runs in CI on vanilla PostgreSQL 18.
- The code is simpler: no hand-written SCRAM derivation to maintain.

### Negative

- The plaintext crosses the TLS connection to Neon and reaches Neon's control plane. Neon is already trusted with all the data and with the migrator's credentials, so this adds little exposure.
- The statement text, including the password, may be kept by `pg_stat_statements` or by server logs on Neon. Only `neon_superuser` members (the owner role, which can reset the password anyway) can read those. Mitigation: if a log or statistics leak is ever suspected, generate a new password and run the script again (it is idempotent).

## Alternatives considered

- **Keep the SCRAM verifier on vanilla PostgreSQL and send plaintext only on Neon:** CI would no longer test the code path used in production. Rejected.
- **Create `hessabi_app` in the Neon console:** puts it in `neon_superuser`, which has `BYPASSRLS` (audit F-09, ADR-0004). Rejected.
- **`SET LOCAL log_statement = 'none'` before the statement:** needs superuser rights, which neither `hessabi_migrator` on Neon nor the CI migrator has. Rejected.

## References

- [ADR-0004](0004-database-neon-roles-prisma-migrations.md), bullet "the password is sent as a SCRAM-SHA-256 verifier …" (superseded by this ADR)
- Neon error observed in T13, 2026-12-02 (request id kept in the private journal)
- Audit (private): F-09

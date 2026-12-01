-- CI only (T19): recreates Neon's role model on a vanilla PostgreSQL 18 service container.
-- Run as the container's `postgres` superuser, BEFORE anything else:
--   psql -v ON_ERROR_STOP=1 -U postgres -f packages/db/sql/ci-bootstrap.sql
--
-- hessabi_migrator mirrors the Neon owner role: NOT a superuser, owns database `hessabi`,
-- may create roles (needed to create hessabi_app). The password is a throwaway CI value
-- for a disposable container: it is not a secret and is used nowhere else.
--
-- hessabi_app is deliberately NOT created here. CI creates it afterwards with the same
-- script the human runs on Neon (scripts/bootstrap-app-role.ts, as hessabi_migrator),
-- so every CI run also tests that script. Then `prisma migrate deploy` applies 0001.
CREATE ROLE hessabi_migrator LOGIN PASSWORD 'ci-migrator' NOSUPERUSER CREATEDB CREATEROLE;
CREATE DATABASE hessabi OWNER hessabi_migrator;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "app_meta" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_meta_pkey" PRIMARY KEY ("key")
);

-- ---------------------------------------------------------------------------
-- Everything above was generated offline by:
--   prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script
-- Everything below was appended by hand (ADR-0004).
-- Applied by `prisma migrate deploy` as hessabi_migrator (the owner).
-- Precondition: hessabi_app already exists (scripts/bootstrap-app-role.ts).
-- Never edit this file once applied anywhere: write a new migration instead.
-- ---------------------------------------------------------------------------

-- Defence in depth: nobody but the owner may create objects in "public".
-- (Already the default since PostgreSQL 15; stated so it never depends on a template.)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Least privilege for the runtime role (ADR-0004). hessabi_app must already exist (bootstrap).
GRANT USAGE ON SCHEMA public TO hessabi_app;
GRANT SELECT ON TABLE app_meta TO hessabi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hessabi_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hessabi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hessabi_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO hessabi_app;

-- Seed: technical marker of the schema baseline.
INSERT INTO app_meta (key, value) VALUES ('schema_baseline', '0001');

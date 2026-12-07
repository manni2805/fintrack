---
name: new-migration
description: Write a TypeORM migration for PostgreSQL test-first – reversible down, household_id and composite foreign keys for tenant tables, safe names, integration test against a real PostgreSQL. Use for every change to the database schema or to stored data.
argument-hint: '<MigrationName>'
---

# New migration: $ARGUMENTS

Rules: CLAUDE.md rules 4, 6 and 8 (household isolation) and the data model in `docs/reference/`.

## 1. Read first

- The data model in `docs/reference/` and the ADRs on persistence. Names, types and relations come from there. If the change is not covered by the data model, or the data model is ambiguous, **report it** instead of deciding.
- The existing migrations in the migrations folder of `apps/api` and the TypeORM data source used by the CLI.

## 2. Rules for the schema

- **Migrations only.** Never `synchronize: true`, not even in tests or development. Never edit a migration that is on `develop` – write a new one.
- **Reversible.** `down` undoes `up` exactly, in reverse order. If a data migration cannot be undone without loss, stop and report it to the owner before writing it.
- **Explicit names** for every constraint and index (`pk_<table>`, `fk_<table>_<column>`, `uq_<table>_<columns>`, `ix_<table>_<columns>`, `ck_<table>_<rule>`), so that `down` and later migrations can refer to them.
- **Naming:** `snake_case` for tables and columns. Avoid words that are reserved in PostgreSQL or in standard SQL (see the "SQL Key Words" appendix of the PostgreSQL manual), e.g. `user`, `order`, `group`, `limit`, `offset`, `default`, `check`, `end`, `year`, `value`, `position`, `range`. Prefer a qualified name such as `app_users`, `sort_order`, `tax_year`, `ends_on`. If the data model uses a reserved word, report it.
- **Tenant tables** (everything that belongs to a household):
  - `household_id uuid not null` with a foreign key to the households table and the delete behaviour from the data model;
  - the parent table has a unique constraint on `(household_id, id)`; child tables reference their parent with a **composite foreign key** `(household_id, <parent>_id) → <parent> (household_id, id)`, so that a row can never point to a row of another household;
  - an index whose leading column is `household_id` for the usual queries.
- **Amounts** in integer cents (`bigint` unless the data model says otherwise), never `numeric` euros or floating point. The `pg` driver returns `bigint` as a string: map it with the shared value transformer (if none exists yet, report it) and reject values beyond `Number.MAX_SAFE_INTEGER`. Add `CHECK` constraints for rules the database can enforce (e.g. non-negative amounts).
- **Time:** `timestamptz` for points in time, `date` for calendar dates (e.g. tax years, due dates).
- **No personal data in seeds or test data** beyond invented German/English sample data; no secrets (peppers, tokens) in the database except as the hashes rule 8 requires.
- **Large tables:** avoid long locks (add columns as nullable first, backfill, then `NOT NULL`); mention slow migrations for the release notes.

## 3. Red – write the integration test first

In the API integration tests (Testcontainers with the PostgreSQL image pinned by digest, the same digest as in Compose – **no database mocks**):

- run all migrations `up` on an empty database, then `down` back to empty, then `up` again (round trip; catches an incomplete `down`);
- assert the resulting schema: columns, types, `NOT NULL`, constraint and index names;
- for tenant tables: inserting a child row that references a parent of **another household** fails with a foreign key violation;
- `CHECK` constraints reject invalid values.

Run `pnpm test:integration` and keep the failing output for the report. If the script or the Testcontainers setup does not exist yet, say so.

## 4. Green – write the migration

- Create it with the migration script of `apps/api` (planned: `pnpm --filter ./apps/api migration:create <Name>`). If the script does not exist yet, say so; do not invent a different generator setup.
- If you use `migration:generate`, read and clean the generated SQL: explicit names, no unrelated changes, a complete `down`.
- Write the entity changes in the same commit. Entities never enable `synchronize`.
- Run `pnpm test:integration` until green, then `pnpm lint`, `pnpm test`, `pnpm build`.

## 5. Docs and changelog

- Update the data model in `docs/reference/` (and its diagram, re-rendered).
- `CHANGELOG.md` → `Unreleased` → "Notes for self-hosters": the migration, what it changes, and whether it is slow or irreversible.
- Commit with the `prepare-commit` skill, scope `db` or the feature (e.g. `feat(db): add savings goals table`).

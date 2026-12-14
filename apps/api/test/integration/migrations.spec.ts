import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDataSourceOptions,
  MIGRATIONS_TABLE,
} from '../../src/database/data-source-options.js';
import { assertSchemaUpToDate, runMigrationCommand } from '../../src/database/migrate.js';
import { migrations } from '../../src/database/migrations/index.js';
import { createTestDatabase, publicTables } from './support.js';

describe('database migrations', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('runs the baseline first, then the slices in order', () => {
    expect(migrations.map((migration) => migration.name)).toEqual([
      'Baseline1796688000000',
      'AuthFoundation1796742000000',
      'InvitationsAndResetTokens1796900000000',
      'HouseholdInvitations1797000000000',
      'ResetTokenPerOriginClass1797100000000',
    ]);
  });

  it('reports pending migrations on an empty database', async () => {
    await expect(assertSchemaUpToDate(dataSource)).rejects.toThrow(
      'The database schema is not up to date: run the migrations first',
    );
  });

  it('runs every migration up, down to an empty schema and up again', async () => {
    const names = migrations.map((migration) => migration.name);

    const applied = await dataSource.runMigrations({ transaction: 'each' });
    expect(applied.map((migration) => migration.name)).toEqual(names);
    expect(await dataSource.showMigrations()).toBe(false);
    await expect(assertSchemaUpToDate(dataSource)).resolves.toBeUndefined();

    while ((await dataSource.query(`SELECT 1 FROM ${MIGRATIONS_TABLE}`)).length > 0) {
      await dataSource.undoLastMigration({ transaction: 'each' });
    }
    expect(await publicTables(dataSource)).toEqual([MIGRATIONS_TABLE]);
    expect(await dataSource.query(`SELECT * FROM ${MIGRATIONS_TABLE}`)).toEqual([]);
    expect(
      await dataSource.query(`SELECT extname FROM pg_extension WHERE extname = 'citext'`),
    ).toEqual([]);

    const reapplied = await dataSource.runMigrations({ transaction: 'each' });
    expect(reapplied.map((migration) => migration.name)).toEqual(names);
  });

  it('keeps the issued reset link over a mailed one when going back to one link per user', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    const [user] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at, created_at)
       VALUES (gen_random_uuid(), 'migration-reset@example.test', 'Erika Musterfrau', 'not-a-hash', 1, now(), now())
       RETURNING id`,
    )) as { id: string }[];
    for (const [origin, byte] of [
      ['self', 1],
      ['cli', 2],
    ] as const) {
      await dataSource.query(
        `INSERT INTO password_reset_token (id, user_id, token_hash, origin, created_at, expires_at)
         VALUES (gen_random_uuid(), $1, $2, $3, now(), now() + interval '1 hour')`,
        [user!.id, Buffer.alloc(32, byte), origin],
      );
    }
    await dataSource.undoLastMigration({ transaction: 'each' });
    expect(
      await dataSource.query('SELECT origin FROM password_reset_token WHERE user_id = $1', [
        user!.id,
      ]),
    ).toEqual([{ origin: 'cli' }]);
    await dataSource.runMigrations({ transaction: 'each' });
  });

  it('never synchronizes the schema from entities', () => {
    expect(dataSource.options.synchronize).toBe(false);
    expect(dataSource.options.migrationsRun).toBe(false);
  });
});

describe('migration command', () => {
  it('runs, shows and reverts migrations and prints only their names', async () => {
    const database = await createTestDatabase();
    const lines: string[] = [];
    const print = (line: string) => lines.push(line);

    await runMigrationCommand('run', database, print);
    await runMigrationCommand('show', database, print);
    await runMigrationCommand('revert', database, print);

    expect(lines).toEqual([
      'Applied migration Baseline1796688000000',
      'Applied migration AuthFoundation1796742000000',
      'Applied migration InvitationsAndResetTokens1796900000000',
      'Applied migration HouseholdInvitations1797000000000',
      'Applied migration ResetTokenPerOriginClass1797100000000',
      'Database schema is up to date (5 migrations applied)',
      'Reverted migration ResetTokenPerOriginClass1797100000000',
    ]);
    expect(lines.join('\n')).not.toContain(database.password);
  });
});

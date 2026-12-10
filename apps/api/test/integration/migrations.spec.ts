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
      'Database schema is up to date (4 migrations applied)',
      'Reverted migration HouseholdInvitations1797000000000',
    ]);
    expect(lines.join('\n')).not.toContain(database.password);
  });
});

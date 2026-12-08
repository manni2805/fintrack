// Migration command of the API: `node dist/database/migrate.js run|revert|show`. Production runs it
// as the one-shot `migrate` service before the API starts (compose.yaml); development runs it with
// `pnpm --filter ./apps/api migration:run` and friends. It reads only the DATABASE_* variables.
import 'reflect-metadata';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { ConfigError, type DatabaseConfig, loadDatabaseConfig } from '../config/app-config.js';
import { createDataSourceOptions } from './data-source-options.js';

export const MIGRATION_COMMANDS = ['run', 'revert', 'show'] as const;
export type MigrationCommand = (typeof MIGRATION_COMMANDS)[number];

export class SchemaNotUpToDateError extends Error {
  constructor() {
    super('The database schema is not up to date: run the migrations first');
    this.name = 'SchemaNotUpToDateError';
  }
}

/** Throws if a migration has not been applied; the API checks this before it accepts traffic. */
export async function assertSchemaUpToDate(dataSource: DataSource): Promise<void> {
  if (await dataSource.showMigrations()) throw new SchemaNotUpToDateError();
}

/** Runs one command and reports what it did through `print` (migration names only). */
export async function runMigrationCommand(
  command: MigrationCommand,
  database: DatabaseConfig,
  print: (line: string) => void,
): Promise<void> {
  const dataSource = new DataSource(createDataSourceOptions(database));
  await dataSource.initialize();
  try {
    if (command === 'run') {
      const applied = await dataSource.runMigrations({ transaction: 'each' });
      if (applied.length === 0) print('No pending migrations');
      for (const migration of applied) print(`Applied migration ${migration.name}`);
    } else if (command === 'revert') {
      const before = await appliedMigrationNames(dataSource);
      await dataSource.undoLastMigration({ transaction: 'each' });
      const reverted = before.at(-1);
      print(reverted === undefined ? 'No migration to revert' : `Reverted migration ${reverted}`);
    } else {
      const pending = await dataSource.showMigrations();
      const count = (await appliedMigrationNames(dataSource)).length;
      if (pending) throw new SchemaNotUpToDateError();
      print(`Database schema is up to date (${count} migration${count === 1 ? '' : 's'} applied)`);
    }
  } finally {
    await dataSource.destroy();
  }
}

async function appliedMigrationNames(dataSource: DataSource): Promise<string[]> {
  const table = dataSource.options.migrationsTableName ?? 'migrations';
  const exists = await dataSource.createQueryRunner().hasTable(table);
  if (!exists) return [];
  const rows: { name: string }[] = await dataSource.query(
    `SELECT name FROM "${table}" ORDER BY "timestamp", id`,
  );
  return rows.map((row) => row.name);
}

async function main(argv: readonly string[]): Promise<number> {
  const command = argv[0];
  if (!MIGRATION_COMMANDS.includes(command as MigrationCommand)) {
    process.stderr.write(`Usage: migrate <${MIGRATION_COMMANDS.join('|')}>\n`);
    return 2;
  }
  try {
    const database = loadDatabaseConfig(process.env);
    await runMigrationCommand(command as MigrationCommand, database, (line) =>
      process.stdout.write(`${line}\n`),
    );
    return 0;
  } catch (error) {
    // Configuration problems and driver errors name no secret; the stack is not needed here.
    const message =
      error instanceof ConfigError ? error.message : `Migration failed: ${errorText(error)}`;
    process.stderr.write(`${message}\n`);
    return 1;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}

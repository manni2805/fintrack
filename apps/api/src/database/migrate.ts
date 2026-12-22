// Migration command of the API: `node dist/database/migrate.js run|revert|show`. Production runs it
// as the one-shot `migrate` service before the API starts (compose.yaml); development runs it with
// `pnpm --filter ./apps/api migration:run` and friends. It reads only the DATABASE_* variables.
import 'reflect-metadata';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource, QueryFailedError } from 'typeorm';
import { ConfigError, type DatabaseConfig, loadDatabaseConfig } from '../config/app-config.js';
import { createDataSourceOptions, MIGRATIONS_TABLE } from './data-source-options.js';

export const MIGRATION_COMMANDS = ['run', 'revert', 'show'] as const;
export type MigrationCommand = (typeof MIGRATION_COMMANDS)[number];

/** The database does not fit this version; the message is written for the operator. */
export abstract class SchemaMismatchError extends Error {}

export class SchemaNotUpToDateError extends SchemaMismatchError {
  constructor() {
    super('The database schema is not up to date: run the migrations first');
    this.name = 'SchemaNotUpToDateError';
  }
}

/** A newer version has migrated the database (ADR 0022): this one must neither read nor write it. */
export class SchemaTooNewError extends SchemaMismatchError {
  constructor(unknown: readonly string[]) {
    super(
      'The database is newer than this version of FinTrack. ' +
        `Migrations this version does not know: ${unknown.join(', ')}. ` +
        'Start the newer version again, or restore the backup from before the update: ' +
        'docs/how-to/self-hosting/update.md, "Go back to the version before"',
    );
    this.name = 'SchemaTooNewError';
  }
}

/**
 * Throws if the database has a migration this version does not know, or lacks one it needs. The API
 * and the admin commands check this before they do anything else. One query; writes nothing.
 */
export async function assertSchemaUpToDate(dataSource: DataSource): Promise<void> {
  assertNoPendingMigration(dataSource, await knownAppliedMigrations(dataSource));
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
    const before = await knownAppliedMigrations(dataSource);
    if (command === 'run') {
      const applied = await dataSource.runMigrations({ transaction: 'each' });
      if (applied.length === 0) print('No pending migrations');
      for (const migration of applied) print(`Applied migration ${migration.name}`);
    } else if (command === 'revert') {
      await dataSource.undoLastMigration({ transaction: 'each' });
      const reverted = before.at(-1);
      print(reverted === undefined ? 'No migration to revert' : `Reverted migration ${reverted}`);
    } else {
      assertNoPendingMigration(dataSource, before);
      const count = before.length;
      print(`Database schema is up to date (${count} migration${count === 1 ? '' : 's'} applied)`);
    }
  } finally {
    await dataSource.destroy();
  }
}

/** The applied migrations, oldest first; throws if this version does not know one of them. */
async function knownAppliedMigrations(dataSource: DataSource): Promise<string[]> {
  const applied = await appliedMigrationNames(dataSource);
  const known = new Set(migrationNames(dataSource));
  const unknown = applied.filter((name) => !known.has(name));
  if (unknown.length > 0) throw new SchemaTooNewError(unknown);
  return applied;
}

function assertNoPendingMigration(dataSource: DataSource, applied: readonly string[]): void {
  if (migrationNames(dataSource).some((name) => !applied.includes(name))) {
    throw new SchemaNotUpToDateError();
  }
}

/** The migrations of this version, under the names TypeORM records. */
function migrationNames(dataSource: DataSource): string[] {
  return dataSource.migrations.map((migration) => migration.name ?? migration.constructor.name);
}

const UNDEFINED_TABLE = '42P01';

async function appliedMigrationNames(dataSource: DataSource): Promise<string[]> {
  try {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT name FROM "${MIGRATIONS_TABLE}" ORDER BY "timestamp", id`,
    );
    return rows.map((row) => row.name);
  } catch (error) {
    // A new database has no table of migrations yet.
    if (error instanceof QueryFailedError && sqlState(error) === UNDEFINED_TABLE) return [];
    throw error;
  }
}

function sqlState(error: QueryFailedError): string | undefined {
  return (error.driverError as { code?: string }).code;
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
      error instanceof ConfigError || error instanceof SchemaMismatchError
        ? error.message
        : `Migration failed: ${errorText(error)}`;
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

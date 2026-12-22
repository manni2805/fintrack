import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/run-cli.js';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import {
  createDataSourceOptions,
  MIGRATIONS_TABLE,
} from '../../src/database/data-source-options.js';
import { assertSchemaUpToDate, runMigrationCommand } from '../../src/database/migrate.js';
import { migrations } from '../../src/database/migrations/index.js';
import { APP_ORIGIN, createTestDatabase, publicTables, TestClock } from './support.js';

const NEWER = [
  'FromTheFuture1999000000000',
  // Older than the newest migration of this version: only the name decides, not the timestamp.
  'MergedLate1796700000000',
];
const REFUSAL =
  'The database is newer than this version of FinTrack. ' +
  'Migrations this version does not know: MergedLate1796700000000, FromTheFuture1999000000000. ' +
  'Start the newer version again, or restore the backup from before the update: ' +
  'docs/how-to/self-hosting/update.md, "Go back to the version before"';

describe('a database that is newer than this version (ADR 0022)', () => {
  let database: DatabaseConfig;
  let dataSource: DataSource;

  beforeEach(async () => {
    database = await createTestDatabase();
    dataSource = new DataSource(createDataSourceOptions(database));
    await dataSource.initialize();
  });

  afterEach(async () => {
    await dataSource.destroy();
  });

  const appliedNames = async (): Promise<string[]> => {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT name FROM ${MIGRATIONS_TABLE} ORDER BY id`,
    );
    return rows.map((row) => row.name);
  };

  /** Records migrations as a newer version would have. */
  const recordNewer = async () => {
    for (const name of NEWER) {
      await dataSource.query(
        `INSERT INTO ${MIGRATIONS_TABLE} ("timestamp", name) VALUES ($1, $2)`,
        [Number(name.slice(-13)), name],
      );
    }
  };

  const migrate = async (command: 'run' | 'revert' | 'show') => {
    const lines: string[] = [];
    await runMigrationCommand(command, database, (line) => lines.push(line));
    return lines;
  };

  it('is refused by the check of the API, naming the unknown migrations and the guide', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    await recordNewer();
    await expect(assertSchemaUpToDate(dataSource)).rejects.toThrow(REFUSAL);
  });

  it.each(['run', 'revert', 'show'] as const)(
    'is refused by migrate %s, unchanged',
    async (cmd) => {
      await dataSource.runMigrations({ transaction: 'each' });
      await recordNewer();
      const before = [await appliedNames(), await publicTables(dataSource)];
      await expect(migrate(cmd)).rejects.toThrow(REFUSAL);
      expect([await appliedNames(), await publicTables(dataSource)]).toEqual(before);
    },
  );

  it('is reported before pending migrations, and those are not applied', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    await dataSource.undoLastMigration({ transaction: 'each' });
    await recordNewer();
    const before = await appliedNames();
    await expect(assertSchemaUpToDate(dataSource)).rejects.toThrow(REFUSAL);
    await expect(migrate('run')).rejects.toThrow(REFUSAL);
    expect(await appliedNames()).toEqual(before);
  });

  it('is refused by the admin commands, which write nothing', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    await recordNewer();
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(
      ['invite'],
      () => ({ database, appOrigin: APP_ORIGIN, clock: new TestClock() }),
      { out: (text) => out.push(text), err: (text) => err.push(text) },
    );
    expect({ code, out, err }).toEqual({ code: 1, out: [], err: [`Failed: ${REFUSAL}`] });
    expect(await dataSource.query('SELECT 1 FROM app_invitation')).toEqual([]);
  });

  it('is not an empty database: the check writes nothing there and migrate works as before', async () => {
    await expect(assertSchemaUpToDate(dataSource)).rejects.toThrow('is not up to date');
    expect(await publicTables(dataSource)).toEqual([]);
    expect(await migrate('revert')).toEqual(['No migration to revert']);
    expect(await migrate('run')).toHaveLength(migrations.length);
    expect(await migrate('run')).toEqual(['No pending migrations']);
    await expect(assertSchemaUpToDate(dataSource)).resolves.toBeUndefined();
  });
});

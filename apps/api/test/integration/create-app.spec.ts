import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import { createApp } from '../../src/create-app.js';
import {
  createDataSourceOptions,
  MIGRATIONS_TABLE,
} from '../../src/database/data-source-options.js';
import { runMigrationCommand } from '../../src/database/migrate.js';
import { captureLogs, createTestDatabase, testConfig } from './support.js';

describe('start of the API (ADR 0022)', () => {
  let database: DatabaseConfig;

  beforeEach(async () => {
    database = await createTestDatabase();
  });

  const query = async (sql: string): Promise<unknown[]> => {
    const dataSource = new DataSource(createDataSourceOptions(database));
    await dataSource.initialize();
    try {
      return await dataSource.query(sql);
    } finally {
      await dataSource.destroy();
    }
  };

  /** Creates the API; returns it with the lines it logged. */
  const start = async () => {
    let app: NestExpressApplication | null = null;
    const logs = await captureLogs(async () => {
      app = await createApp(testConfig(database));
    });
    const lines = logs
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { level: string; message: string; context: string });
    return { app: app as NestExpressApplication | null, lines };
  };

  it('starts on a database that fits, with the messages of the start in the log', async () => {
    await runMigrationCommand('run', database, () => undefined);
    const { app, lines } = await start();
    expect(app).not.toBeNull();
    await app?.close();
    expect(lines.map((line) => line.message)).toContain('Starting Nest application...');
  });

  // Docker restarts the container again and again: every attempt adds this one line, nothing else.
  it('refuses a newer database with one line in the log, before any job writes', async () => {
    await runMigrationCommand('run', database, () => undefined);
    await query(
      `INSERT INTO ${MIGRATIONS_TABLE} ("timestamp", name) VALUES (1999000000000, 'FromTheFuture1999000000000')`,
    );
    const { app, lines } = await start();
    expect(app).toBeNull();
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'fatal',
        context: 'Bootstrap',
        message: expect.stringContaining('does not know: FromTheFuture1999000000000.'),
      }),
    ]);
    // The first job of a start stores the settings of the instance.
    expect(await query('SELECT 1 FROM instance_settings')).toEqual([]);
  });

  it('refuses a database with pending migrations the same way', async () => {
    const { app, lines } = await start();
    expect(app).toBeNull();
    expect(lines.map((line) => line.message)).toEqual([
      'The database schema is not up to date: run the migrations first',
    ]);
  });
});

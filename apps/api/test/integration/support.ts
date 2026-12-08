import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { inject } from 'vitest';
import type { AppConfig, DatabaseConfig } from '../../src/config/app-config.js';

/** Creates an empty database for one test file and returns its connection settings. */
export async function createTestDatabase(): Promise<DatabaseConfig> {
  const server = inject('postgres');
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = new DataSource({
    type: 'postgres',
    host: server.host,
    port: server.port,
    username: server.user,
    password: server.password,
    database: 'postgres',
  });
  await admin.initialize();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.destroy();
  }
  return {
    host: server.host,
    port: server.port,
    name,
    user: server.user,
    password: server.password,
  };
}

/** Test values only; none of them is a real secret. */
export function testConfig(
  database: DatabaseConfig,
  overrides: Partial<AppConfig> = {},
): AppConfig {
  return {
    production: true,
    port: 0,
    appOrigin: 'https://fintrack.test',
    database,
    pepper: 'integration-test-pepper-0123456789abcdef',
    registrationMode: 'invite',
    smtp: null,
    logLevel: 'info',
    ...overrides,
  };
}

/** Names of the tables in the public schema, sorted. */
export async function publicTables(dataSource: DataSource): Promise<string[]> {
  const rows: { table_name: string }[] = await dataSource.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
  );
  return rows.map((row) => row.table_name);
}

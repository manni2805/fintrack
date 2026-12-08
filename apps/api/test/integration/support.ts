import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { inject, vi } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import {
  COMMON_PASSWORDS,
  type CommonPasswordCheck,
  loadCommonPasswords,
} from '../../src/auth/password/common-passwords.js';
import { configureApp } from '../../src/app.setup.js';
import type { AppConfig, DatabaseConfig } from '../../src/config/app-config.js';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createLogger } from '../../src/logging/logger.js';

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
    pepper: { id: 1, value: 'integration-test-pepper-0123456789abcdef', previous: null },
    registrationMode: 'invite',
    householdInviteSignup: false,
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

/** The tiny list of common passwords of the tests (`passwordpassword`, `qwertyuiopasdf`, …). */
export const testCommonPasswords = (): CommonPasswordCheck =>
  loadCommonPasswords(fileURLToPath(new URL('../fixtures/common-passwords.txt', import.meta.url)));

/** Providers the tests replace. */
export interface TestOverrides {
  /** Default: the fixture list, so the tests do not depend on the bundled list. */
  commonPasswords?: CommonPasswordCheck;
}

/**
 * The API as main.ts builds it (same module, logger and settings), with extra controllers for the
 * tests. The schema is migrated first, as in production.
 */
export async function createTestApp(
  config: AppConfig,
  controllers: Type[] = [],
  overrides: TestOverrides = {},
): Promise<NestExpressApplication> {
  const migrator = new DataSource(createDataSourceOptions(config.database));
  await migrator.initialize();
  await migrator.runMigrations({ transaction: 'each' });
  await migrator.destroy();

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register(config)],
    controllers,
  })
    .overrideProvider(COMMON_PASSWORDS)
    .useValue(overrides.commonPasswords ?? testCommonPasswords())
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: createLogger(config.logLevel),
  });
  configureApp(app);
  await app.init();
  return app;
}

/** Everything the process writes to stdout and stderr while `action` runs. */
export async function captureLogs(action: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const capture = (chunk: unknown): boolean => {
    chunks.push(typeof chunk === 'string' ? chunk : String(chunk));
    return true;
  };
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  try {
    await action();
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
  }
  return chunks.join('');
}

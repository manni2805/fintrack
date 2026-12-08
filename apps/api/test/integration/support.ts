import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { inject, vi } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import {
  COMMON_PASSWORDS,
  type CommonPasswordCheck,
  loadCommonPasswords,
} from '../../src/auth/password/common-passwords.js';
import { SESSION_COOKIE } from '../../src/auth/session/session-cookie.js';
import { configureApp } from '../../src/app.setup.js';
import { CLOCK, type Clock } from '../../src/common/clock.js';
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

/** A clock the tests move forward by hand (session expiry, rate-limit windows). */
export class TestClock implements Clock {
  constructor(private current = new Date()) {}

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

/** Providers the tests replace. */
export interface TestOverrides {
  /** Default: the fixture list, so the tests do not depend on the bundled list. */
  commonPasswords?: CommonPasswordCheck;
  /** Default: the system clock. */
  clock?: Clock;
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
    .overrideProvider(CLOCK)
    .useValue(overrides.clock ?? { now: () => new Date() })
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

/** The app's origin in testConfig and the headers of a same-origin request from the web app. */
export const APP_ORIGIN = 'https://fintrack.test';
export const SAME_ORIGIN = { Origin: APP_ORIGIN, 'Sec-Fetch-Site': 'same-origin' } as const;

/** The value of the session cookie a response sets, or `undefined`. */
export function sessionCookieOf(response: request.Response): string | undefined {
  const header = response.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((line) => line.startsWith(`${SESSION_COOKIE}=`));
  return cookie?.slice(SESSION_COOKIE.length + 1).split(';')[0];
}

/** The `Cookie` header for a session token. */
export const cookieHeader = (token: string) => `${SESSION_COOKIE}=${token}`;

export interface BrowserSession {
  /** Value of the session cookie. */
  token: string;
  /** The synchronizer token for X-CSRF-Token. */
  csrfToken: string;
}

/**
 * What the web app does first: `GET /api/auth/csrf`, which creates a pre-session if `token` is
 * not a valid session. Returns the session cookie value (new or the same) and the CSRF token.
 */
export async function fetchCsrf(
  server: App,
  options: { token?: string; ip?: string } = {},
): Promise<BrowserSession> {
  let call = request(server).get('/api/auth/csrf');
  if (options.token !== undefined) call = call.set('Cookie', cookieHeader(options.token));
  if (options.ip !== undefined) call = call.set('X-Forwarded-For', options.ip);
  const response = await call;
  if (response.status !== 200) throw new Error(`GET /api/auth/csrf answered ${response.status}`);
  const token = sessionCookieOf(response) ?? options.token;
  if (token === undefined) throw new Error('GET /api/auth/csrf set no session cookie');
  return { token, csrfToken: (response.body as { csrfToken: string }).csrfToken };
}

/** Headers of a state-changing request of the web app within `session`. */
export const withSession = (session: BrowserSession, ip?: string): Record<string, string> => ({
  ...SAME_ORIGIN,
  Cookie: cookieHeader(session.token),
  'X-CSRF-Token': session.csrfToken,
  ...(ip === undefined ? {} : { 'X-Forwarded-For': ip }),
});

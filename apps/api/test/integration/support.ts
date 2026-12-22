import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { inject, vi } from 'vitest';
import { Account } from '../../src/accounts/account.entity.js';
import { AppModule } from '../../src/app.module.js';
import { PUSH_REQUEST, type PushRequest } from '../../src/push/push-sender.service.js';
import {
  COMMON_PASSWORDS,
  type CommonPasswordCheck,
  loadCommonPasswords,
} from '../../src/auth/password/common-passwords.js';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import { SESSION_COOKIE } from '../../src/auth/session/session-cookie.js';
import { configureApp } from '../../src/app.setup.js';
import { CLOCK, type Clock } from '../../src/common/clock.js';
import { uuidv7 } from '../../src/common/uuid.js';
import type { AppConfig, DatabaseConfig } from '../../src/config/app-config.js';
import {
  MIGRATIONS_TABLE,
  createDataSourceOptions,
} from '../../src/database/data-source-options.js';
import { Booking } from '../../src/bookings/booking.entity.js';
import { Goal } from '../../src/goals/goal.entity.js';
import { Rate } from '../../src/rates/rate.entity.js';
import { AppInvitationService } from '../../src/invitations/app-invitation.service.js';
import { createLogger } from '../../src/logging/logger.js';
import { onServer, runName } from './test-databases.js';

/** Creates an empty database for one test file and returns its connection settings. */
export async function createTestDatabase(): Promise<DatabaseConfig> {
  const server = inject('postgres');
  const name = runName('test', inject('runId'));
  await onServer(server, (postgres) => postgres.query(`CREATE DATABASE "${name}"`));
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
    localMfa: 'optional',
    smtp: null,
    webPush: null,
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

/** Reverts migrations, newest first, up to and including `name`. */
export async function undoThrough(dataSource: DataSource, name: string): Promise<void> {
  const applied = () =>
    dataSource.query(`SELECT 1 FROM ${MIGRATIONS_TABLE} WHERE name = $1`, [name]);
  while (((await applied()) as unknown[]).length > 0) {
    await dataSource.undoLastMigration({ transaction: 'each' });
  }
}

/** The tiny list of common passwords of the tests (`passwordpassword`, `qwertyuiopasdf`, …). */
export const testCommonPasswords = (): CommonPasswordCheck =>
  loadCommonPasswords(fileURLToPath(new URL('../fixtures/common-passwords.txt', import.meta.url)));

/**
 * A clock the tests move by hand (session expiry, rate-limit windows). A test that counts requests
 * against a fixed-window limit uses one, so that the run never crosses a window boundary by chance.
 */
export class TestClock implements Clock {
  constructor(private current = new Date()) {}

  now(): Date {
    return new Date(this.current);
  }

  set(date: Date): void {
    this.current = new Date(date);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

const noPushService: PushRequest = () => {
  throw new Error('This test has no push service');
};

/** Providers the tests replace. */
export interface TestOverrides {
  /** Default: the fixture list, so the tests do not depend on the bundled list. */
  commonPasswords?: CommonPasswordCheck;
  /** Default: the system clock. */
  clock?: Clock;
  /** Default: none, so that no test can reach a real push service. */
  pushRequest?: PushRequest;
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
    .overrideProvider(PUSH_REQUEST)
    .useValue(overrides.pushRequest ?? noPushService)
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

/**
 * E-mail addresses that `isEmail()` of validator.js accepts, but with a blank, a control or an
 * invisible character: a mail could go to another address.
 */
export const BLANK_OR_INVISIBLE_EMAILS = [
  '"a\r\nBcc: evil"@example.org',
  '"a\nb"@example.org',
  '"a\tb"@example.org',
  '"a\u007Fb"@example.org',
  '"a b"@example.org',
  'vic\u2003tim@example.org',
  'erika@exam\u200Bple.org',
];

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

export interface SeededUser {
  id: string;
  householdId: string;
  email: string;
  password: string;
}

/**
 * A user with a private household, membership and preferences, as setup or sign-up creates them,
 * written directly to the database (sign-up arrives in a later slice).
 */
export async function seedUser(
  app: NestExpressApplication,
  options: { email: string; password?: string; name?: string; pepperId?: number; hash?: string },
): Promise<SeededUser> {
  const dataSource = app.get(DataSource);
  const password = options.password ?? 'a long and quiet morning by the lake';
  const stored =
    options.hash === undefined
      ? await app.get(PasswordHasher).hash(password)
      : { hash: options.hash, pepperId: options.pepperId ?? 1 };
  const id = randomUUID();
  const householdId = randomUUID();
  await dataSource.transaction(async (manager) => {
    await manager.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [
        id,
        options.name ?? 'Max Mustermann',
        options.email,
        stored.hash,
        options.pepperId ?? stored.pepperId,
      ],
    );
    await manager.query(
      `INSERT INTO household (id, is_private, created_by) VALUES ($1, true, $2)`,
      [householdId, id],
    );
    await manager.query(
      `INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, 'admin', true)`,
      [householdId, id],
    );
    await manager.query(
      `INSERT INTO user_preferences (user_id, active_household_id) VALUES ($1, $2)`,
      [id, householdId],
    );
  });
  return { id, householdId, email: options.email, password };
}

/** Marks an account as deactivated, or not, and nothing else: its sessions and links stay. */
export async function setDeactivated(
  dataSource: DataSource,
  userId: string,
  deactivated = true,
): Promise<void> {
  await dataSource.query('UPDATE app_user SET deactivated_at = $2 WHERE id = $1', [
    userId,
    deactivated ? new Date() : null,
  ]);
}

/** Makes a user the administrator of an instance that is set up, without a transfer (ADR 0030). */
export async function makeAdministrator(dataSource: DataSource, userId: string): Promise<void> {
  await dataSource.query(
    `UPDATE instance_settings
        SET admin_user_id = $1, setup_completed_at = COALESCE(setup_completed_at, now())`,
    [userId],
  );
}

/**
 * An app invitation created like the CLI creates it (7 days, optionally bound to `email`); returns
 * its id and the token of its link.
 */
export async function createAppInvitation(
  app: NestExpressApplication,
  email: string | null = null,
): Promise<{ id: string; token: string }> {
  const created = await app.get(AppInvitationService).create({ email, origin: 'cli' });
  return { id: created.id, token: created.token };
}

/** Signs in through the API like the web app: pre-session, then POST /api/auth/login. */
export async function signIn(
  server: App,
  credentials: { email: string; password: string },
  ip?: string,
): Promise<BrowserSession> {
  const pre = await fetchCsrf(server, { ip });
  const response = await request(server)
    .post('/api/auth/login')
    .set(withSession(pre, ip))
    .send({ email: credentials.email, password: credentials.password });
  if (response.status !== 200) throw new Error(`POST /api/auth/login answered ${response.status}`);
  const token = sessionCookieOf(response);
  if (token === undefined) throw new Error('POST /api/auth/login set no session cookie');
  return fetchCsrf(server, { token, ip });
}

export interface SeededMember {
  userId: string;
  role?: 'admin' | 'member';
  canEdit?: boolean;
}

/**
 * A shared household with its members, written directly to the database. The first member is
 * the creator; switches not given are on.
 */
export async function seedHousehold(
  app: NestExpressApplication,
  options: {
    name?: string;
    members: SeededMember[];
    sharing?: Partial<Record<'goals' | 'rates' | 'balances' | 'exemption', boolean>>;
  },
): Promise<string> {
  const dataSource = app.get(DataSource);
  const id = randomUUID();
  const share = { goals: true, rates: true, balances: true, exemption: true, ...options.sharing };
  await dataSource.transaction(async (manager) => {
    await manager.query(
      `INSERT INTO household (id, name, is_private, share_goals, share_rates, share_balances,
                              share_exemption, created_by)
       VALUES ($1, $2, false, $3, $4, $5, $6, $7)`,
      [
        id,
        options.name ?? 'Wir zwei',
        share.goals,
        share.rates,
        share.balances,
        share.exemption,
        options.members[0]?.userId ?? null,
      ],
    );
    let joined = Date.parse('2026-12-01T08:00:00Z');
    for (const member of options.members) {
      await manager.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, member.userId, member.role ?? 'member', member.canEdit ?? false, new Date(joined)],
      );
      joined += 60_000;
    }
  });
  return id;
}

/** An account, written directly to the database; values not given are those of a new account. */
export async function seedAccount(
  app: NestExpressApplication,
  householdId: string,
  values: Partial<Account> = {},
): Promise<string> {
  const now = app.get<Clock>(CLOCK).now();
  const id = values.id ?? uuidv7(now);
  await app
    .get(DataSource)
    .getRepository(Account)
    .insert({
      id,
      householdId,
      ownerId: null,
      name: `Konto ${id}`,
      type: 'checking',
      bankKey: null,
      bankName: null,
      balanceCents: 0,
      balanceUpdatedAt: now,
      attentionIgnoredAt: null,
      createdBy: values.ownerId ?? null,
      createdAt: now,
      ...values,
    });
  return id;
}

/** A savings goal, written directly to the database. */
export async function seedGoal(
  app: NestExpressApplication,
  householdId: string,
  accountId: string,
  values: Partial<Goal> = {},
): Promise<string> {
  const now = app.get<Clock>(CLOCK).now();
  const id = values.id ?? uuidv7(now);
  await app
    .get(DataSource)
    .getRepository(Goal)
    .insert({
      id,
      householdId,
      accountId,
      name: `Ziel ${id}`,
      icon: 'target',
      targetCents: 100_000,
      dueDate: null,
      // As if the user had chosen the due date.
      dueAnchor: values.dueDate ?? null,
      repeatRule: { type: 'none' },
      cycleNo: 1,
      dueChosenCycleNo: 1,
      createdBy: null,
      createdAt: now,
      ...values,
    });
  return id;
}

/** A booking in the current cycle of a goal, written directly to the database. */
export async function seedBooking(
  app: NestExpressApplication,
  householdId: string,
  goalId: string,
  values: Partial<Booking> = {},
): Promise<string> {
  const now = app.get<Clock>(CLOCK).now();
  const id = values.id ?? uuidv7(now);
  const [goal] = (await app
    .get(DataSource)
    .query('SELECT cycle_no FROM goal WHERE id = $1', [goalId])) as { cycle_no: number }[];
  await app
    .get(DataSource)
    .getRepository(Booking)
    .insert({
      id,
      householdId,
      goalId,
      cycleNo: goal?.cycle_no ?? 1,
      type: 'in',
      amountCents: 10_000,
      bookingDate: '2026-12-14',
      note: null,
      createdBy: null,
      createdAt: now,
      editedAt: null,
      deletedAt: null,
      source: 'manual',
      rateId: null,
      ...values,
    });
  return id;
}

/** A savings rate of a goal, written directly to the database: monthly from today, never ending. */
export async function seedRate(
  app: NestExpressApplication,
  householdId: string,
  goalId: string,
  values: Partial<Rate> = {},
): Promise<string> {
  const now = app.get<Clock>(CLOCK).now();
  const id = values.id ?? uuidv7(now);
  await app
    .get(DataSource)
    .getRepository(Rate)
    .insert({
      id,
      householdId,
      goalId,
      amountCents: 4_500,
      rhythm: { type: 'monthly' },
      startDate: '2026-12-14',
      endRule: { type: 'never' },
      executedCount: 0,
      lastRunOn: null,
      status: 'active',
      endedAt: null,
      createdBy: null,
      createdAt: now,
      ...values,
    });
  return id;
}

/** The audit events of one action, oldest first. */
export async function auditEvents(
  app: NestExpressApplication,
  action: string,
): Promise<
  {
    actor_user_id: string | null;
    household_id: string | null;
    target_type: string | null;
    target_id: string | null;
    meta: Record<string, unknown>;
  }[]
> {
  return app.get(DataSource).query(
    `SELECT actor_user_id, household_id, target_type, target_id, meta
         FROM audit_event WHERE action = $1 ORDER BY occurred_at, id`,
    [action],
  );
}

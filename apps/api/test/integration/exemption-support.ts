import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { uuidv7 } from '../../src/common/uuid.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

/**
 * The users of the exemption tests: the managing user, a member of a shared household with them, and
 * somebody who shares nothing with them.
 */
export type ExemptionUser = 'manager' | 'member' | 'stranger';
const USERS: readonly ExemptionUser[] = ['manager', 'member', 'stranger'];

export type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/** The API with three signed-in users, each with a private household and their own person. */
export class ExemptionTestApp {
  readonly clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  app!: NestExpressApplication;
  server!: App;
  dataSource!: DataSource;
  readonly users = {} as Record<ExemptionUser, SeededUser>;
  /** The own person of each user. */
  readonly ownPersons = {} as Record<ExemptionUser, string>;
  /** A shared household of the manager (admin) and the member, sharing everything. */
  sharedHouseholdId!: string;
  private readonly sessions = {} as Record<ExemptionUser, BrowserSession>;

  async start(): Promise<void> {
    this.app = await createTestApp(testConfig(await createTestDatabase()), [], {
      clock: this.clock,
    });
    this.server = this.app.getHttpServer() as App;
    this.dataSource = this.app.get(DataSource);
    for (const user of USERS) {
      const name = { manager: 'Alex Muster', member: 'Sam Muster', stranger: 'Kim Fremd' }[user];
      this.users[user] = await seedUser(this.app, { email: `${user}@example.org`, name });
      this.ownPersons[user] = await this.seedPerson(this.users[user].householdId, {
        userId: this.users[user].id,
      });
      this.sessions[user] = await signIn(this.server, this.users[user]);
    }
    this.sharedHouseholdId = await seedHousehold(this.app, {
      members: [{ userId: this.users.manager.id, role: 'admin' }, { userId: this.users.member.id }],
    });
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  /** The private household of a user. */
  hid(user: ExemptionUser = 'manager'): string {
    return this.users[user].householdId;
  }

  /** A request of the web app of `user`. */
  send(user: ExemptionUser, method: Method, path: string) {
    return request(this.server)[method](`/api${path}`).set(withSession(this.sessions[user]));
  }

  /** A request without a session. */
  anonymous(method: Method, path: string) {
    return request(this.server)[method](`/api${path}`);
  }

  /** A UUID v7 of now, as the device creates it. */
  newId(): string {
    return uuidv7(this.clock.now());
  }

  /**
   * A person written directly to the database: the user's own one with `userId`, or one with a name
   * (sign-up creates the own one; seedUser does not).
   */
  async seedPerson(
    householdId: string,
    values: { userId?: string; name?: string } = {},
  ): Promise<string> {
    const id = this.newId();
    await this.dataSource.query(
      `INSERT INTO person (id, household_id, user_id, display_name, created_by, created_at)
       VALUES ($1, $2, $3, $4, NULL, $5)`,
      [
        id,
        householdId,
        values.userId ?? null,
        values.userId === undefined ? (values.name ?? 'Kim') : null,
        this.clock.now(),
      ],
    );
    return id;
  }

  /** The rows of a table in a household, for checks that nothing changed. */
  rows(table: string, householdId: string): Promise<Record<string, unknown>[]> {
    return this.dataSource.query(
      `SELECT * FROM ${table} WHERE household_id = $1 ORDER BY created_at, id`,
      [householdId],
    );
  }
}

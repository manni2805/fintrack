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

  /** A year of the tax year through the API; the user's own person by default. */
  async createYear(
    user: ExemptionUser = 'manager',
    personIds: string[] = [this.ownPersons[user]],
    taxYear = 2026,
  ): Promise<string> {
    const response = await this.send(
      user,
      'post',
      `/households/${this.hid(user)}/exemption-years`,
    ).send({ id: this.newId(), taxYear, personIds });
    if (response.status !== 201) throw new Error(`year not created: ${response.status}`);
    return response.body.id as string;
  }

  /** An order of a year through the API. */
  async createOrder(
    yearId: string,
    values: object = {},
    user: ExemptionUser = 'manager',
  ): Promise<string> {
    const response = await this.send(user, 'post', `/exemption-years/${yearId}/orders`).send({
      id: this.newId(),
      bankKey: 'ing',
      amountCents: 50_000,
      ...values,
    });
    if (response.status !== 201) throw new Error(`order not created: ${response.status}`);
    return response.body.id as string;
  }

  /** The holder of a year. */
  async holderOf(yearId: string): Promise<string> {
    const [row] = (await this.dataSource.query(
      'SELECT holder_id FROM exemption_year WHERE id = $1',
      [yearId],
    )) as { holder_id: string }[];
    if (row === undefined) throw new Error('no such year');
    return row.holder_id;
  }

  /** Shares a holder into a household through the API. */
  async share(holderId: string, householdId = this.sharedHouseholdId): Promise<void> {
    const response = await this.send(
      'manager',
      'put',
      `/exemption-holders/${holderId}/shares/${householdId}`,
    );
    if (response.status !== 204) throw new Error(`not shared: ${response.status}`);
  }

  /** Every share there is, as `[household, holder, who shared it]`. */
  async storedShares(): Promise<[string, string, string | null][]> {
    const rows = (await this.dataSource.query(
      'SELECT household_id, holder_id, shared_by FROM exemption_share ORDER BY created_at, household_id',
    )) as { household_id: string; holder_id: string; shared_by: string | null }[];
    return rows.map((row) => [row.household_id, row.holder_id, row.shared_by]);
  }

  /** Removes every exemption record (usages first: they keep their orders). */
  async clearExemption(): Promise<void> {
    await this.dataSource.query('DELETE FROM exemption_usage');
    await this.dataSource.query('DELETE FROM exemption_holder');
  }

  /** The rows of a table in a household, for checks that nothing changed. */
  rows(table: string, householdId: string): Promise<Record<string, unknown>[]> {
    return this.dataSource.query(
      `SELECT * FROM ${table} WHERE household_id = $1 ORDER BY created_at, id`,
      [householdId],
    );
  }
}

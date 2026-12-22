import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { Account } from '../../src/accounts/account.entity.js';
import type { AppConfig } from '../../src/config/app-config.js';
import {
  type BrowserSession,
  type TestOverrides,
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

/** The members of the shared household of the account tests, and somebody who is not in it. */
export type Person = 'admin' | 'editor' | 'viewer' | 'stranger';
export const PEOPLE: readonly Person[] = ['admin', 'editor', 'viewer', 'stranger'];

/** The API with four signed-in users and helpers for the accounts (S06, S07, B09, B10). */
export class AccountsTestApp {
  readonly clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  app!: NestExpressApplication;
  server!: App;
  dataSource!: DataSource;
  readonly users = {} as Record<Person, SeededUser>;
  protected readonly sessions = {} as Record<Person, BrowserSession>;

  async start(changes: Partial<AppConfig> = {}, overrides: TestOverrides = {}): Promise<void> {
    const config = { ...testConfig(await createTestDatabase()), ...changes };
    this.app = await createTestApp(config, [], { clock: this.clock, ...overrides });
    this.server = this.app.getHttpServer() as App;
    this.dataSource = this.app.get(DataSource);
    for (const person of PEOPLE) {
      this.users[person] = await seedUser(this.app, { email: `${person}@example.org` });
      this.sessions[person] = await signIn(this.server, this.users[person]);
    }
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  /** A shared household with an admin (without `can_edit`), an editor and a viewer. */
  household(
    sharing: { balances?: boolean; goals?: boolean; rates?: boolean } = {},
  ): Promise<string> {
    return seedHousehold(this.app, {
      members: [
        { userId: this.users.admin.id, role: 'admin' },
        { userId: this.users.editor.id, canEdit: true },
        { userId: this.users.viewer.id },
      ],
      sharing,
    });
  }

  /** A request of the web app of `person`. */
  send(person: Person, method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string) {
    return request(this.server)[method](`/api${path}`).set(withSession(this.sessions[person]));
  }

  /** The stored rows of a household, oldest first. */
  stored(householdId: string): Promise<Account[]> {
    return this.dataSource
      .getRepository(Account)
      .find({ where: { householdId }, order: { createdAt: 'ASC', id: 'ASC' } });
  }
}

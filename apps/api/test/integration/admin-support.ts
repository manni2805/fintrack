import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  createTestApp,
  createTestDatabase,
  makeAdministrator,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

/** A request to the administration. */
export interface AdminCall {
  method: 'get' | 'patch' | 'post' | 'delete';
  path: string;
  body?: Record<string, unknown>;
}

/** An instance with its administrator, signed in, for the tests of `/api/admin`. */
export class AdminTestApp {
  readonly clock = new TestClock(new Date('2026-12-22T09:00:00.000Z'));
  app!: NestExpressApplication;
  server!: App;
  dataSource!: DataSource;
  admin!: SeededUser;
  /** The session of the administrator. */
  session!: BrowserSession;
  /** Keeps the addresses apart from those of other test files, which share one Mailpit. */
  private readonly run = randomUUID().slice(0, 8);
  private users = 0;
  private addresses = 0;

  async start(overrides: Parameters<typeof testConfig>[1] = {}): Promise<void> {
    const config = testConfig(await createTestDatabase(), overrides);
    this.app = await createTestApp(config, [], { clock: this.clock });
    this.server = this.app.getHttpServer() as App;
    this.dataSource = this.app.get(DataSource);
    this.admin = await this.newUser('admin');
    await makeAdministrator(this.dataSource, this.admin.id);
    this.session = await this.signIn(this.admin);
  }

  /** A client address of its own, so the limits per address of other tests do not count. */
  ip(): string {
    this.addresses += 1;
    return `198.51.${Math.floor(this.addresses / 250)}.${(this.addresses % 250) + 1}`;
  }

  newUser(who = 'person'): Promise<SeededUser> {
    this.users += 1;
    return seedUser(this.app, { email: `${who}-${this.users}-${this.run}@example.test` });
  }

  signIn(user: SeededUser): Promise<BrowserSession> {
    return signIn(this.server, user, this.ip());
  }

  /** Any request to the administration, as the administrator or in another session. */
  async call(
    { method, path, body }: AdminCall,
    session: BrowserSession = this.session,
  ): Promise<Response> {
    return request(this.server)[method](path).set(withSession(session)).send(body);
  }

  /** `POST /api/admin/users/:userId/<action>` as the administrator, or in another session. */
  async post(
    userId: string,
    action: string,
    body: Record<string, unknown> = {},
    session: BrowserSession = this.session,
  ): Promise<Response> {
    return request(this.server)
      .post(`/api/admin/users/${userId}/${action}`)
      .set(withSession(session))
      .send(body);
  }

  /** Runs `change` while the password of the administrator is checked, before the locks are taken. */
  async whileProving(
    change: () => Promise<unknown>,
    send: () => Promise<Response>,
  ): Promise<Response> {
    const hasher = this.app.get(PasswordHasher);
    const verify = hasher.verify.bind(hasher);
    const spy = vi.spyOn(hasher, 'verify').mockImplementationOnce(async (...args) => {
      await change();
      return verify(...args);
    });
    try {
      return await send();
    } finally {
      spy.mockRestore();
    }
  }

  /** The rows of `user_session` of a user, signed in or pending. */
  async sessionsOf(userId: string): Promise<unknown[]> {
    return (await this.dataSource.query(
      'SELECT id FROM user_session WHERE user_id = $1 OR pending_user_id = $1',
      [userId],
    )) as unknown[];
  }
}

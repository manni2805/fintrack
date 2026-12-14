import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  TestClock,
  auditEvents,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  testConfig,
  withSession,
} from './support.js';

const NEW_PASSWORD = 'a brand new and long passphrase';
let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

describe('a password reset while a sign-in with the old password runs (ADR 0024)', () => {
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  let optional: NestExpressApplication;
  let required: NestExpressApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    const database = await createTestDatabase();
    optional = await createTestApp(testConfig(database), [], { clock });
    required = await createTestApp(testConfig(database, { localMfa: 'required' }), [], { clock });
    dataSource = optional.get(DataSource);
  });

  afterAll(async () => {
    await optional.close();
    await required.close();
  });

  const serverOf = (app: NestExpressApplication) => app.getHttpServer() as App;

  const login = async (app: NestExpressApplication, user: SeededUser, password: string) => {
    const pre = await fetchCsrf(serverOf(app), { ip: clientIp() });
    return request(serverOf(app))
      .post('/api/auth/login')
      .set(withSession(pre))
      .send({ email: user.email, password });
  };

  const reset = async (user: SeededUser) => {
    const links = optional.get(PasswordResetLinks);
    const { link } = await links.create({ userId: user.id, origin: 'cli' });
    const pre = await fetchCsrf(serverOf(optional), { ip: clientIp() });
    const response = await request(serverOf(optional))
      .post('/api/auth/password/reset')
      .set(withSession(pre))
      .send({ token: link.split('#token=')[1], password: NEW_PASSWORD });
    expect(response.status).toBe(204);
  };

  /** Signs in with the old password; the reset commits right after that password was checked. */
  const loginOvertakenByReset = async (
    app: NestExpressApplication,
    user: SeededUser,
    { needsRehash = false } = {},
  ) => {
    const hasher = app.get(PasswordHasher);
    const verify = hasher.verify.bind(hasher);
    const spy = vi.spyOn(hasher, 'verify').mockImplementationOnce(async (stored, password) => {
      const result = await verify(stored, password);
      expect(result.valid).toBe(true);
      clock.advance(1000);
      await reset(user);
      return { ...result, needsRehash };
    });
    try {
      return await login(app, user, user.password);
    } finally {
      spy.mockRestore();
    }
  };

  const sessionsOf = (user: SeededUser) =>
    dataSource.query('SELECT 1 FROM user_session WHERE user_id = $1 OR pending_user_id = $1', [
      user.id,
    ]);

  const expectRefused = async (response: request.Response, user: SeededUser) => {
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
    expect(await sessionsOf(user)).toEqual([]);
  };

  it('starts no session', async () => {
    const user = await seedUser(optional, { email: 'race-plain@example.org' });
    await expectRefused(await loginOvertakenByReset(optional, user), user);
    expect(await auditEvents(optional, 'auth.signIn.failed')).toContainEqual(
      expect.objectContaining({
        target_id: user.id,
        meta: { reason: 'wrong_password', ip: expect.any(String) },
      }),
    );
  });

  it('leaves no pending sign-in that could enter a code', async () => {
    const user = await seedUser(optional, { email: 'race-factor@example.org' });
    await enrolAuthenticator(optional, clock, user);
    await expectRefused(await loginOvertakenByReset(optional, user), user);
  });

  it('leaves no pending sign-in that could set up a second factor', async () => {
    const user = await seedUser(optional, { email: 'race-enrol@example.org' });
    await expectRefused(await loginOvertakenByReset(required, user), user);
  });

  it('does not write the old password back when it is hashed again', async () => {
    const user = await seedUser(optional, { email: 'race-rehash@example.org' });
    const response = await loginOvertakenByReset(optional, user, { needsRehash: true });
    await expectRefused(response, user);
    expect((await login(optional, user, user.password)).status).toBe(401);
    expect((await login(optional, user, NEW_PASSWORD)).status).toBe(200);
  });

  it('lets two sign-ins that both hash the password again succeed', async () => {
    const user = await seedUser(optional, { email: 'race-both@example.org' });
    const hasher = optional.get(PasswordHasher);
    const verify = hasher.verify.bind(hasher);
    const spy = vi.spyOn(hasher, 'verify').mockImplementation(async (stored, password) => ({
      ...(await verify(stored, password)),
      needsRehash: true,
    }));
    const responses = await Promise.all([1, 2].map(() => login(optional, user, user.password)));
    spy.mockRestore();
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
  });

  it('never waits for a new reset link of the same account in a circle', async () => {
    const user = await seedUser(optional, { email: 'race-link@example.org' });
    const { link } = await optional
      .get(PasswordResetLinks)
      .create({ userId: user.id, origin: 'cli' });
    const pre = await fetchCsrf(serverOf(optional), { ip: clientIp() });
    // The same steps as `PasswordResetLinks.create`, stopped between the two locks.
    const overtaken = await dataSource.transaction(async (manager) => {
      await manager.query('SELECT 1 FROM app_user WHERE id = $1 FOR SHARE', [user.id]);
      const response = request(serverOf(optional))
        .post('/api/auth/password/reset')
        .set(withSession(pre))
        .send({ token: link.split('#token=')[1], password: NEW_PASSWORD })
        .then((result) => result.status);
      await vi.waitFor(
        async () => {
          const waiting = await dataSource.query(
            `SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
          expect(waiting).not.toEqual([]);
        },
        { timeout: 10_000, interval: 50 },
      );
      await manager.query('DELETE FROM password_reset_token WHERE user_id = $1', [user.id]);
      return { response };
    });
    // The newer link won: the old one is simply no longer valid.
    expect(await overtaken.response).toBe(404);
  });
});

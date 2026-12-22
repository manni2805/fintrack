import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  TestClock,
  auditEvents,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  setDeactivated,
  signIn,
  testConfig,
  withSession,
} from './support.js';

let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

/** The account is only marked in the database here; ending its sessions is another matter. */
describe('signing in to a deactivated account (ADR 0030)', () => {
  const clock = new TestClock(new Date('2026-12-22T09:00:00.000Z'));
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let user: SeededUser;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    counter += 1;
    user = await seedUser(app, { email: `deactivated-${counter}@example.org` });
    await dataSource.query('DELETE FROM audit_event');
  });

  afterAll(async () => {
    await app.close();
  });

  const login = async (password = user.password, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    return request(server)
      .post('/api/auth/login')
      .set(withSession(pre, ip))
      .send({ email: user.email, password });
  };
  const sessionsOfUser = () =>
    dataSource.query('SELECT 1 FROM user_session WHERE user_id = $1 OR pending_user_id = $1', [
      user.id,
    ]);
  const expectRefused = async (response: request.Response) => {
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.ACCOUNT_DEACTIVATED });
    expect(sessionCookieOf(response)).toBeUndefined();
    expect(await sessionsOfUser()).toEqual([]);
    expect(await auditEvents(app, 'auth.signIn.succeeded')).toEqual([]);
    expect(await auditEvents(app, 'auth.signIn.failed')).toEqual([
      {
        actor_user_id: null,
        household_id: null,
        target_type: 'app_user',
        target_id: user.id,
        meta: { reason: 'deactivated', ip: expect.any(String) },
      },
    ]);
  };

  it('is refused with the right password', async () => {
    await setDeactivated(dataSource, user.id);
    await expectRefused(await login());
    await setDeactivated(dataSource, user.id, false);
    expect((await login()).status).toBe(200);
  });

  it('is refused before the second factor', async () => {
    await enrolAuthenticator(app, clock, user);
    await setDeactivated(dataSource, user.id);
    await expectRefused(await login());
  });

  it('says nothing to somebody with a wrong password', async () => {
    const before = await login('not the password at all');
    await setDeactivated(dataSource, user.id);
    const after = await login('not the password at all');
    expect(after.status).toBe(401);
    expect(after.body).toEqual(before.body);
  });

  it('counts the attempt and clears no counter', async () => {
    await setDeactivated(dataSource, user.id);
    const ip = clientIp();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 12 && statuses.at(-1) !== 429; attempt += 1) {
      statuses.push((await login(user.password, ip)).status);
    }
    expect(statuses[0]).toBe(403);
    expect(statuses.at(-1)).toBe(429);
  });

  it('does not hash the password again', async () => {
    await setDeactivated(dataSource, user.id);
    const hasher = app.get(PasswordHasher);
    const verify = hasher.verify.bind(hasher);
    const spy = vi.spyOn(hasher, 'verify').mockImplementationOnce(async (...args) => ({
      ...(await verify(...args)),
      needsRehash: true,
    }));
    await expectRefused(await login());
    spy.mockRestore();
    expect(await auditEvents(app, 'auth.password.rehashed')).toEqual([]);
  });

  it('is refused if the account is deactivated while the password is checked', async () => {
    const hasher = app.get(PasswordHasher);
    const verify = hasher.verify.bind(hasher);
    const spy = vi.spyOn(hasher, 'verify').mockImplementationOnce(async (...args) => {
      const result = await verify(...args);
      await setDeactivated(dataSource, user.id);
      return result;
    });
    await expectRefused(await login());
    spy.mockRestore();
  });

  it('makes a session that is still there no session', async () => {
    const session = await signIn(server, user, clientIp());
    const me = () => request(server).get('/api/auth/me').set('Cookie', cookieHeader(session.token));
    expect((await me()).status).toBe(200);
    await setDeactivated(dataSource, user.id);
    const refused = await me();
    expect(refused.status).toBe(401);
    expect(refused.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    // The browser starts again with an anonymous session.
    expect((await fetchCsrf(server, { token: session.token })).token).not.toBe(session.token);
  });

  it('makes a pending sign-in that is still there no sign-in', async () => {
    const authenticator = await enrolAuthenticator(app, clock, user);
    const pending = await fetchCsrf(server, { token: sessionCookieOf(await login()) });
    await setDeactivated(dataSource, user.id);
    const verify = () =>
      request(server)
        .post('/api/auth/mfa/verify')
        .set(withSession(pending))
        .send({ code: authenticator.code() });
    const refused = await verify();
    // As for every session that has ended: its CSRF token is worth nothing.
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    await setDeactivated(dataSource, user.id, false);
    expect((await verify()).status).toBe(200);
  });
});

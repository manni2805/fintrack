import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  TestClock,
  cookieHeader,
  createAppInvitation,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const PASSWORD = 'a long and quiet morning by the lake';
let ipCounter = 0;
const clientIp = () => `192.0.2.${++ipCounter}`;

/** Two instances on one database stand for a restart with another `AUTH_LOCAL_MFA` (ADR 0024). */
describe('AUTH_LOCAL_MFA', () => {
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  const apps: NestExpressApplication[] = [];
  let database: DatabaseConfig;
  let optional: NestExpressApplication;
  let required: NestExpressApplication;

  const start = async (onDatabase: DatabaseConfig, localMfa: 'optional' | 'required') => {
    const app = await createTestApp(testConfig(onDatabase, { localMfa }), [], { clock });
    apps.push(app);
    return app;
  };
  const serverOf = (app: NestExpressApplication) => app.getHttpServer() as App;

  beforeAll(async () => {
    database = await createTestDatabase();
    optional = await start(database, 'optional');
    required = await start(database, 'required');
  });

  afterAll(async () => {
    for (const app of apps) await app.close();
  });

  const post = async (app: NestExpressApplication, path: string, body: object) => {
    const ip = clientIp();
    const pre = await fetchCsrf(serverOf(app), { ip });
    return request(serverOf(app)).post(path).set(withSession(pre, ip)).send(body);
  };

  const login = (app: NestExpressApplication, user: SeededUser) =>
    post(app, '/api/auth/login', { email: user.email, password: user.password });

  const me = (app: NestExpressApplication, token: string) =>
    request(serverOf(app)).get('/api/auth/me').set('Cookie', cookieHeader(token));

  it('is told by GET /api/config', async () => {
    for (const [app, localMfa] of [
      [optional, 'optional'],
      [required, 'required'],
    ] as const) {
      const response = await request(serverOf(app)).get('/api/config');
      expect(response.body).toMatchObject({ localMfa });
    }
  });

  it('optional: a user without a second factor is signed in', async () => {
    const user = await seedUser(optional, { email: 'optional@example.org' });
    expect((await login(optional, user)).body).toEqual({ status: 'signedIn' });
  });

  it('required: a user without one must set it up first and reaches nothing else', async () => {
    const user = await seedUser(required, { email: 'required@example.org' });
    const response = await login(required, user);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'mfaEnrolmentRequired' });
    const pending = await fetchCsrf(serverOf(required), { token: sessionCookieOf(response) });
    const calls = [
      request(serverOf(required)).get('/api/auth/me'),
      request(serverOf(required)).get('/api/households'),
      request(serverOf(required)).get('/api/me/sessions'),
      request(serverOf(required)).patch('/api/me').send({ name: 'Mallory' }),
    ];
    for (const call of calls) {
      const answer = await call.set(withSession(pending));
      expect(answer.status).toBe(401);
      expect(answer.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    }
  });

  it('required: a user with a second factor is asked for a code as before', async () => {
    const user = await seedUser(required, { email: 'required-factor@example.org' });
    await enrolAuthenticator(required, clock, user);
    expect((await login(required, user)).body).toEqual({ status: 'mfaRequired' });
  });

  it('required: sign-up leads to the set-up of the second factor, too', async () => {
    const { token } = await createAppInvitation(required);
    const response = await post(required, '/api/auth/register', {
      name: 'Max Mustermann',
      email: 'sign-up@example.org',
      password: PASSWORD,
      language: 'de',
      invitationToken: token,
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'mfaEnrolmentRequired' });
    expect((await me(required, sessionCookieOf(response)!)).status).toBe(401);
  });

  it('required: the instance setup leads to the set-up of the second factor, too', async () => {
    const fresh = await start(await createTestDatabase(), 'required');
    const response = await post(fresh, '/api/setup', {
      name: 'Erika Musterfrau',
      email: 'admin@example.org',
      password: PASSWORD,
      language: 'de',
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'mfaEnrolmentRequired' });
    expect((await me(fresh, sessionCookieOf(response)!)).status).toBe(401);
  });

  describe('switched to required', () => {
    it('ends sessions without a second factor at once, on every request', async () => {
      const user = await seedUser(optional, { email: 'switched@example.org' });
      const session = await signIn(serverOf(optional), user, clientIp());
      expect((await me(optional, session.token)).status).toBe(200);

      const read = await me(required, session.token);
      expect(read.status).toBe(401);
      expect(read.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
      const write = await request(serverOf(required))
        .patch('/api/me')
        .set(withSession(session))
        .send({ name: 'Mallory' });
      expect(write.status).toBe(401);
      const changePassword = await request(serverOf(required))
        .put('/api/auth/password')
        .set(withSession(session))
        .send({ currentPassword: user.password, newPassword: 'a fresh and rather long one' });
      expect(changePassword.status).toBe(401);
      // Ended, not only hidden: going back to optional does not bring it back.
      expect((await me(optional, session.token)).status).toBe(401);
      // The browser gets a new pre-session and can sign in again.
      const next = await fetchCsrf(serverOf(required), { token: session.token, ip: clientIp() });
      expect(next.token).not.toBe(session.token);
    });

    it('keeps a session whose second factor was checked', async () => {
      const user = await seedUser(optional, { email: 'verified@example.org' });
      const authenticator = await enrolAuthenticator(optional, clock, user);
      const response = await login(optional, user);
      const pending = await fetchCsrf(serverOf(optional), { token: sessionCookieOf(response) });
      const verified = await request(serverOf(optional))
        .post('/api/auth/mfa/verify')
        .set(withSession(pending))
        .send({ code: authenticator.code() });
      expect((await me(required, sessionCookieOf(verified)!)).status).toBe(200);
    });
  });
});

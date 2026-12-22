import { createHash } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrolAuthenticator } from './mfa-support.js';
import {
  TestClock,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const sha256 = (value: string) => createHash('sha256').update(value).digest();
const PASSWORD = 'ein langer Satz als Passwort';

let ipCounter = 0;
const clientIp = () => `203.0.113.${++ipCounter}`;

describe('how a session started (ADR 0024)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-14T08:00:00.000Z'));

  beforeAll(async () => {
    app = await createTestApp(
      testConfig(await createTestDatabase(), { registrationMode: 'open' }),
      [],
      {
        clock,
      },
    );
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const stateOf = async (token: string) => {
    const [row] = await dataSource.query(
      'SELECT auth_method, mfa_verified_at FROM user_session WHERE token_hash = $1',
      [sha256(token)],
    );
    return row as { auth_method: string | null; mfa_verified_at: Date | null };
  };

  const post = async (path: string, body: Record<string, unknown>) => {
    const pre = await fetchCsrf(server, { ip: clientIp() });
    const response = await request(server).post(path).set(withSession(pre)).send(body);
    expect(response.status).toBeLessThan(300);
    return sessionCookieOf(response)!;
  };

  const password = { auth_method: 'password', mfa_verified_at: null };

  it('is recorded as password by setup, sign-up and sign-in', async () => {
    const person = { name: 'Erika Musterfrau', password: PASSWORD, language: 'de' };
    const setup = await post('/api/setup', { ...person, email: 'erika@example.org' });
    expect(await stateOf(setup)).toEqual(password);
    const signUp = await post('/api/auth/register', { ...person, email: 'max@example.org' });
    expect(await stateOf(signUp)).toEqual(password);
    const login = await post('/api/auth/login', { email: 'max@example.org', password: PASSWORD });
    expect(await stateOf(login)).toEqual(password);
  });

  it('is kept on the user as the last sign-in, a pending one and a rotation are not', async () => {
    const lastSignIn = async (email: string) => {
      const [row] = (await dataSource.query(
        'SELECT last_sign_in_at FROM app_user WHERE email = $1',
        [email],
      )) as { last_sign_in_at: Date | null }[];
      return row?.last_sign_in_at;
    };
    const person = { name: 'Erika Musterfrau', password: PASSWORD, language: 'de' };
    const email = 'last@example.org';
    await post('/api/auth/register', { ...person, email });
    expect(await lastSignIn(email)).toEqual(clock.now());

    const user = await seedUser(app, { email: 'last-factor@example.org' });
    expect(await lastSignIn(user.email)).toBeNull();
    const session = await signIn(server, user, clientIp());
    const signedInAt = clock.now();
    clock.advance(60_000);
    const change = { currentPassword: user.password, newPassword: `${user.password} again` };
    const rotated = await request(server)
      .put('/api/auth/password')
      .set(withSession(session))
      .send(change);
    expect(rotated.status).toBe(204);
    expect(await lastSignIn(user.email)).toEqual(signedInAt);

    const authenticator = await enrolAuthenticator(app, clock, user);
    const pending = await post('/api/auth/login', {
      email: user.email,
      password: change.newPassword,
    });
    expect(await lastSignIn(user.email)).toEqual(signedInAt);
    const verified = await request(server)
      .post('/api/auth/mfa/verify')
      .set(withSession(await fetchCsrf(server, { token: pending })))
      .send({ code: authenticator.code() });
    expect(verified.status).toBe(200);
    expect(await lastSignIn(user.email)).toEqual(clock.now());
  });

  it('is empty for an anonymous pre-session', async () => {
    const pre = await fetchCsrf(server, { ip: clientIp() });
    expect(await stateOf(pre.token)).toEqual({ auth_method: null, mfa_verified_at: null });
  });

  it('survives a password change, second factor included', async () => {
    const user = await seedUser(app, { email: 'keeps@example.org' });
    const session = await signIn(server, user, clientIp());
    const verifiedAt = new Date('2026-12-14T07:59:00.000Z');
    await dataSource.query('UPDATE user_session SET mfa_verified_at = $2 WHERE token_hash = $1', [
      sha256(session.token),
      verifiedAt,
    ]);
    const response = await request(server)
      .put('/api/auth/password')
      .set(withSession(session))
      .send({ currentPassword: user.password, newPassword: 'a fresh and rather long passphrase' });
    expect(response.status).toBe(204);
    const rotated = sessionCookieOf(response)!;
    expect(rotated).not.toBe(session.token);
    expect(await stateOf(rotated)).toEqual({
      auth_method: 'password',
      mfa_verified_at: verifiedAt,
    });
  });
});

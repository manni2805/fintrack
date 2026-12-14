import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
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
  testConfig,
  withSession,
} from './support.js';

const MINUTE = 60 * 1000;
let ipCounter = 0;
const clientIp = () => {
  ipCounter += 1;
  return `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
};

describe('sign-in with a second factor (ADR 0024)', () => {
  let app: NestExpressApplication;
  let server: App;
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  let userCounter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
  });

  afterAll(async () => {
    await app.close();
  });

  const newUser = async (): Promise<{ user: SeededUser; authenticator: Authenticator }> => {
    // Every user starts with an empty rate-limit window.
    clock.advance(15 * MINUTE);
    const user = await seedUser(app, { email: `mfa-${++userCounter}@example.org` });
    return { user, authenticator: await enrolAuthenticator(app, clock, user) };
  };

  const login = async (user: SeededUser, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    return request(server)
      .post('/api/auth/login')
      .set(withSession(pre, ip))
      .send({ email: user.email, password: user.password });
  };

  const me = (token: string) =>
    request(server).get('/api/auth/me').set('Cookie', cookieHeader(token));

  it('asks for a code after the right password and signs nobody in', async () => {
    const { user } = await newUser();
    const response = await login(user);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'mfaRequired' });
    expect((await me(sessionCookieOf(response)!)).status).toBe(401);
    expect(await auditEvents(app, 'auth.signIn.mfaRequired')).toContainEqual(
      expect.objectContaining({
        actor_user_id: null,
        target_id: user.id,
        meta: { ip: expect.any(String), purpose: 'verify' },
      }),
    );
    const succeeded = await auditEvents(app, 'auth.signIn.succeeded');
    expect(succeeded.filter((event) => event.actor_user_id === user.id)).toEqual([]);
  });

  it('answers a wrong password as before, without a word about the second factor', async () => {
    const { user } = await newUser();
    const response = await login({ ...user, password: 'not the right password' });
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
  });
});

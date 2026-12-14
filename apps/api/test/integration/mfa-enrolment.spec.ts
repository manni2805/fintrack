import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticatorApp } from './mfa-support.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  auditEvents,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const MINUTE = 60 * 1000;
let ipCounter = 0;
const clientIp = () => `203.0.113.${++ipCounter}`;

describe('setting up the second factor (ADR 0024)', () => {
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  let optional: NestExpressApplication;
  let required: NestExpressApplication;
  let dataSource: DataSource;
  let userCounter = 0;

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
  const newUser = () => seedUser(optional, { email: `enrol-${++userCounter}@example.org` });

  const post = (
    app: NestExpressApplication,
    path: string,
    session: BrowserSession,
    body: object = {},
  ) => request(serverOf(app)).post(path).set(withSession(session)).send(body);

  const me = (app: NestExpressApplication, token: string) =>
    request(serverOf(app)).get('/api/auth/me').set('Cookie', cookieHeader(token));

  const status = async (token: string) =>
    (await request(serverOf(optional)).get('/api/me/mfa').set('Cookie', cookieHeader(token))).body;

  const expectCodeRefused = (response: request.Response) => {
    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual({ code: { code: MFA_CODE_INVALID, params: {} } });
  };

  describe('from the profile', () => {
    const START = '/api/me/mfa/enrolment';
    const CONFIRM = '/api/me/mfa/enrolment/confirm';

    const signedIn = async () => {
      const user = await newUser();
      return { user, session: await signIn(serverOf(optional), user, clientIp()) };
    };

    const start = async (user: SeededUser, session: BrowserSession) => {
      const response = await post(optional, START, session, { currentPassword: user.password });
      expect(response.status).toBe(200);
      return authenticatorApp((response.body as { secret: string }).secret, clock);
    };

    it('needs the password, shows the secret once and counts only after the first code', async () => {
      const { user, session } = await signedIn();
      expect(await status(session.token)).toEqual({
        enabled: false,
        enabledAt: null,
        recoveryCodesLeft: 0,
        policy: 'optional',
      });
      const response = await post(optional, START, session, { currentPassword: user.password });
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const { secret, otpauthUri } = response.body as Record<string, string>;
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(otpauthUri).toBe(
        `otpauth://totp/FinTrack:${encodeURIComponent(user.email)}?secret=${secret}&issuer=FinTrack&algorithm=SHA1&digits=6&period=30`,
      );
      expect(await status(session.token)).toMatchObject({ enabled: false });

      const code = authenticatorApp(secret!, clock).code();
      const confirmed = await post(optional, CONFIRM, session, { code });
      expect(confirmed.status).toBe(200);
      expect(confirmed.headers['cache-control']).toBe('no-store');
      expect(confirmed.body).toEqual({ recoveryCodes: expect.any(Array) });
      expect(confirmed.body.recoveryCodes).toHaveLength(10);
      expect(await status(sessionCookieOf(confirmed)!)).toEqual({
        enabled: true,
        enabledAt: clock.now().toISOString(),
        recoveryCodesLeft: 10,
        policy: 'optional',
      });
      expect(await auditEvents(optional, 'auth.mfa.enrolled')).toContainEqual(
        expect.objectContaining({
          actor_user_id: user.id,
          target_id: user.id,
          meta: { ip: expect.any(String), endedSessions: 0 },
        }),
      );
    });

    it('rotates this session, marks it as checked and ends every other one', async () => {
      const { user, session } = await signedIn();
      const other = await signIn(serverOf(optional), user, clientIp());
      const app = await start(user, session);
      const confirmed = await post(optional, CONFIRM, session, { code: app.code() });
      const token = sessionCookieOf(confirmed)!;
      expect(token).not.toBe(session.token);
      expect((await me(optional, session.token)).status).toBe(401);
      expect((await me(optional, other.token)).status).toBe(401);
      expect((await me(optional, token)).status).toBe(200);
      // The session is as good as one after a sign-in with a code.
      expect((await me(required, token)).status).toBe(200);
    });

    it('refuses a wrong password, and starts nothing', async () => {
      const { user, session } = await signedIn();
      const response = await post(optional, START, session, { currentPassword: 'not mine' });
      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual({
        currentPassword: { code: CURRENT_PASSWORD_INCORRECT, params: {} },
      });
      expect(
        await dataSource.query('SELECT 1 FROM user_totp WHERE user_id = $1', [user.id]),
      ).toEqual([]);
      expect((await auditEvents(optional, 'auth.mfa.failed')).at(-1)).toMatchObject({
        target_id: user.id,
        meta: { reason: 'wrong_password', step: 'enrolment' },
      });
    });

    it('shares the limit of 5 password attempts with the password change', async () => {
      const { user, session } = await signedIn();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await post(optional, START, session, { currentPassword: 'not mine' });
      }
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await request(serverOf(optional))
          .put('/api/auth/password')
          .set(withSession(session))
          .send({ currentPassword: 'not mine', newPassword: 'a fresh and rather long one' });
      }
      const limited = await post(optional, START, session, { currentPassword: user.password });
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBeDefined();
    });

    it('refuses a wrong first code and can still be confirmed', async () => {
      const { user, session } = await signedIn();
      const app = await start(user, session);
      expectCodeRefused(await post(optional, CONFIRM, session, { code: app.wrongCode() }));
      expect((await post(optional, CONFIRM, session, { code: app.code() })).status).toBe(200);
    });

    it('answers 409 when nothing was started or the hour is over', async () => {
      const { user, session } = await signedIn();
      for (const response of [
        await post(optional, CONFIRM, session, { code: '123456' }),
        await (async () => {
          const app = await start(user, session);
          clock.advance(60 * MINUTE);
          return post(optional, CONFIRM, session, { code: app.code() });
        })(),
      ]) {
        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: ErrorCode.MFA_ENROLMENT_EXPIRED });
      }
    });

    it('answers 409 when the second factor is already set up', async () => {
      const { user, session } = await signedIn();
      const app = await start(user, session);
      const confirmed = await post(optional, CONFIRM, session, { code: app.code() });
      const next = await fetchCsrf(serverOf(optional), { token: sessionCookieOf(confirmed) });
      const again = await post(optional, START, next, { currentPassword: user.password });
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: ErrorCode.MFA_ALREADY_ENABLED });
    });

    it('needs a signed-in session, the right origin and the CSRF token', async () => {
      const { user, session } = await signedIn();
      const anonymous = await fetchCsrf(serverOf(optional), { ip: clientIp() });
      const body = { currentPassword: user.password, code: '123456' };
      for (const path of [START, CONFIRM]) {
        expect((await post(optional, path, anonymous, body)).status).toBe(401);
        const foreign = await request(serverOf(optional))
          .post(path)
          .set({ ...withSession(session), Origin: 'https://evil.example' })
          .send(body);
        expect(foreign.status).toBe(403);
        expect(foreign.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      }
      expect((await request(serverOf(optional)).get('/api/me/mfa')).status).toBe(401);
    });

    it('validates the bodies', async () => {
      const { session } = await signedIn();
      expect((await post(optional, START, session)).body.errors).toHaveProperty('currentPassword');
      expect((await post(optional, CONFIRM, session)).body.errors).toHaveProperty('code');
    });
  });
});

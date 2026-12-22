import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SecondFactorService } from '../../src/auth/mfa/second-factor.service.js';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import { type Authenticator, authenticatorApp, enrolAuthenticator } from './mfa-support.js';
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
const RECOVERY_CODES = '/api/me/mfa/recovery-codes';
const TURN_OFF = '/api/me/mfa/turn-off';
const REPLACE = '/api/me/mfa/replacement';
const REPLACE_CONFIRM = '/api/me/mfa/replacement/confirm';
let ipCounter = 0;
const clientIp = () => `203.0.113.${++ipCounter}`;

interface Person {
  user: SeededUser;
  app: Authenticator;
  session: BrowserSession;
}

describe('managing the second factor (ADR 0024)', () => {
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

  const post = (path: string, session: BrowserSession, body: object = {}, app = optional) =>
    request(serverOf(app)).post(path).set(withSession(session)).send(body);

  const login = async (user: SeededUser) => {
    const ip = clientIp();
    const pre = await fetchCsrf(serverOf(optional), { ip });
    return request(serverOf(optional))
      .post('/api/auth/login')
      .set(withSession(pre, ip))
      .send({ email: user.email, password: user.password });
  };

  /** Signs in with password and code, like a browser. */
  const signInWithCode = async (user: SeededUser, code: string) => {
    const pending = await fetchCsrf(serverOf(optional), {
      token: sessionCookieOf(await login(user)),
    });
    const response = await post('/api/auth/mfa/verify', pending, { code });
    return {
      response,
      session: response.status === 200 ? await next(response) : pending,
    };
  };

  const next = (response: request.Response) =>
    fetchCsrf(serverOf(optional), { token: sessionCookieOf(response) });

  const person = async (): Promise<Person> => {
    clock.advance(15 * MINUTE);
    const user = await seedUser(optional, {
      email: `manage-${++userCounter}@example.org`,
    });
    const app = await enrolAuthenticator(optional, clock, user);
    const { session } = await signInWithCode(user, app.recoveryCodes[9]!);
    return { user, app, session };
  };

  const proof = ({ user, app }: Person) => ({
    currentPassword: user.password,
    code: app.code(),
  });

  const me = (session: BrowserSession, app = optional) =>
    request(serverOf(app)).get('/api/auth/me').set('Cookie', cookieHeader(session.token));

  const status = async (session: BrowserSession) =>
    (
      await request(serverOf(optional))
        .get('/api/me/mfa')
        .set('Cookie', cookieHeader(session.token))
    ).body as {
      enabled: boolean;
      enabledAt: string | null;
      recoveryCodesLeft: number;
    };

  /** The events of an action about one user, as `{ actor, meta }`; many share the test clock's time. */
  const eventsOf = async (action: string, { user }: Person) =>
    (await auditEvents(optional, action))
      .filter((event) => event.target_id === user.id)
      .map((event) => ({ actor: event.actor_user_id, meta: event.meta }));

  describe.each([RECOVERY_CODES, TURN_OFF, REPLACE])('POST %s', (path) => {
    it('needs the current password and a valid code', async () => {
      const someone = await person();
      const other = await person();
      const wrongPassword = await post(path, someone.session, {
        currentPassword: 'not my password',
        code: someone.app.code(),
      });
      expect(wrongPassword.status).toBe(400);
      expect(wrongPassword.body.errors).toEqual({
        currentPassword: { code: CURRENT_PASSWORD_INCORRECT, params: {} },
      });
      expect(await eventsOf('auth.mfa.failed', someone)).toContainEqual({
        actor: null,
        meta: expect.objectContaining({ reason: 'wrong_password' }),
      });
      for (const code of [someone.app.wrongCode(), other.app.code(), other.app.recoveryCodes[0]]) {
        const response = await post(path, someone.session, {
          ...proof(someone),
          code,
        });
        expect(response.status).toBe(400);
        expect(response.body.errors).toEqual({
          code: { code: MFA_CODE_INVALID, params: {} },
        });
      }
      expect(await eventsOf('auth.mfa.failed', someone)).toContainEqual({
        actor: null,
        meta: expect.objectContaining({ reason: 'wrong_code' }),
      });
      expect(await status(someone.session)).toMatchObject({
        enabled: true,
        recoveryCodesLeft: 9,
      });
    });

    it('accepts a recovery code instead, for someone without the phone', async () => {
      const someone = await person();
      const body = { ...proof(someone), code: someone.app.recoveryCodes[0] };
      expect((await post(path, someone.session, body)).status).toBeLessThan(300);
      expect(await eventsOf('auth.mfa.recoveryCodeUsed', someone)).toContainEqual({
        actor: someone.user.id,
        meta: expect.objectContaining({ recoveryCodesLeft: 8 }),
      });
    });

    it('does not use a code up when the password is wrong', async () => {
      const someone = await person();
      const code = someone.app.code();
      await post(path, someone.session, {
        currentPassword: 'not my password',
        code,
      });
      expect((await post(path, someone.session, { ...proof(someone), code })).status).toBeLessThan(
        300,
      );
    });

    it.each([
      [
        'the session ended',
        'DELETE FROM user_session WHERE user_id = $1',
        401,
        { code: ErrorCode.UNAUTHENTICATED },
      ],
      [
        'the password changed',
        `UPDATE app_user SET password_changed_at = password_changed_at + interval '1 second'
          WHERE id = $1`,
        400,
        { errors: { currentPassword: { code: CURRENT_PASSWORD_INCORRECT } } },
      ],
      [
        'the second factor was removed',
        'DELETE FROM user_totp WHERE user_id = $1',
        409,
        { code: ErrorCode.MFA_NOT_ENABLED },
      ],
    ])('changes nothing if %s while the password was checked', async (_, change, code, body) => {
      const someone = await person();
      const hasher = optional.get(PasswordHasher);
      const verify = hasher.verify.bind(hasher);
      const spy = vi.spyOn(hasher, 'verify').mockImplementationOnce(async (...args) => {
        await dataSource.query(change, [someone.user.id]);
        return verify(...args);
      });
      const secondFactor = () =>
        dataSource.query(
          `SELECT code_hash::text AS value, used_at FROM user_recovery_code WHERE user_id = $1
           UNION ALL SELECT replacement_secret::text, NULL FROM user_totp WHERE user_id = $1
           ORDER BY value`,
          [someone.user.id],
        );
      const before = (await secondFactor()) as unknown[];
      const response = await post(path, someone.session, proof(someone));
      spy.mockRestore();
      expect(response.status).toBe(code);
      expect(response.body).toMatchObject(body);
      const gone = code === 409 ? 1 : 0;
      expect(await secondFactor()).toHaveLength(before.length - gone);
      if (gone === 0) expect(await secondFactor()).toEqual(before);
    });

    it('shares the limit of 5 codes per account with the sign-in', async () => {
      const someone = await person();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await post(path, someone.session, {
          ...proof(someone),
          code: someone.app.wrongCode(),
        });
      }
      expect((await post(path, someone.session, proof(someone))).status).toBe(429);
      const { response } = await signInWithCode(someone.user, someone.app.code());
      expect(response.status).toBe(429);
    });

    it('answers 409 without a second factor', async () => {
      const user = await seedUser(optional, {
        email: `none-${++userCounter}@example.org`,
      });
      const session = await signIn(serverOf(optional), user, clientIp());
      const body = { currentPassword: user.password, code: '123456' };
      const response = await post(path, session, body);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.MFA_NOT_ENABLED });
    });

    it('needs a signed-in session, the right origin, the CSRF token and a valid body', async () => {
      const someone = await person();
      const anonymous = await fetchCsrf(serverOf(optional), { ip: clientIp() });
      expect((await post(path, anonymous, proof(someone))).status).toBe(401);
      const foreign = await request(serverOf(optional))
        .post(path)
        .set({
          ...withSession(someone.session),
          Origin: 'https://evil.example',
        })
        .send(proof(someone));
      expect(foreign.status).toBe(403);
      const empty = await post(path, someone.session);
      expect(empty.status).toBe(400);
      expect(Object.keys(empty.body.errors).sort()).toEqual(['code', 'currentPassword']);
    });
  });

  it('regenerates the recovery codes: ten new ones, the old ones stop working', async () => {
    const someone = await person();
    const response = await post(RECOVERY_CODES, someone.session, proof(someone));
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const { recoveryCodes } = response.body as { recoveryCodes: string[] };
    expect(recoveryCodes).toHaveLength(10);
    expect(await status(someone.session)).toMatchObject({
      recoveryCodesLeft: 10,
    });
    expect(await eventsOf('auth.mfa.recoveryCodesRegenerated', someone)).toEqual([
      {
        actor: someone.user.id,
        meta: expect.objectContaining({ ip: expect.any(String) }),
      },
    ]);
    const old = await signInWithCode(someone.user, someone.app.recoveryCodes[1]!);
    expect(old.response.status).toBe(400);
    const fresh = await signInWithCode(someone.user, recoveryCodes[0]!);
    expect(fresh.response.status).toBe(200);
  });

  describe('turning it off', () => {
    it('removes authenticator and recovery codes; the password is enough again', async () => {
      const someone = await person();
      // A sign-in that waits for a code ends: there is nothing left to verify.
      const pending = await fetchCsrf(serverOf(optional), {
        token: sessionCookieOf(await login(someone.user)),
      });
      const response = await post(TURN_OFF, someone.session, proof(someone));
      expect(response.status).toBe(204);
      expect(await status(someone.session)).toMatchObject({
        enabled: false,
        enabledAt: null,
        recoveryCodesLeft: 0,
      });
      const left = await dataSource.query(
        `SELECT user_id FROM user_totp WHERE user_id = $1
         UNION ALL SELECT user_id FROM user_recovery_code WHERE user_id = $1
         UNION ALL SELECT pending_user_id FROM user_session WHERE pending_user_id = $1`,
        [someone.user.id],
      );
      expect(left).toEqual([]);
      expect(
        (
          await post('/api/auth/mfa/verify', pending, {
            code: someone.app.code(),
          })
        ).status,
      ).toBe(403);
      expect((await login(someone.user)).body).toEqual({ status: 'signedIn' });
      expect(await eventsOf('auth.mfa.turnedOff', someone)).toEqual([
        {
          actor: someone.user.id,
          meta: expect.objectContaining({ ip: expect.any(String) }),
        },
      ]);
    });

    it('makes the sessions count as not checked, should it become required later', async () => {
      const someone = await person();
      expect((await me(someone.session, required)).status).toBe(200);
      await post(TURN_OFF, someone.session, proof(someone));
      expect((await me(someone.session)).status).toBe(200);
      expect((await me(someone.session, required)).status).toBe(401);
    });

    it('is forbidden while the second factor is required', async () => {
      const someone = await person();
      const response = await post(TURN_OFF, someone.session, proof(someone), required);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await status(someone.session)).toMatchObject({ enabled: true });
    });
  });

  describe('replacing the authenticator', () => {
    const start = async (someone: Person) => {
      const response = await post(REPLACE, someone.session, proof(someone));
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.otpauthUri).toContain(response.body.secret);
      clock.advance(30 * 1000);
      return authenticatorApp((response.body as { secret: string }).secret, clock);
    };

    it('keeps the old one until the first code of the new one', async () => {
      const someone = await person();
      const before = await status(someone.session);
      const other = await signInWithCode(someone.user, someone.app.recoveryCodes[0]!);
      const replacement = await start(someone);
      expect((await signInWithCode(someone.user, replacement.code())).response.status).toBe(400);
      const third = await signInWithCode(someone.user, someone.app.code());
      expect(third.response.status).toBe(200);

      const wrong = await post(REPLACE_CONFIRM, someone.session, {
        code: replacement.wrongCode(),
      });
      expect(wrong.body.errors).toEqual({
        code: { code: MFA_CODE_INVALID, params: {} },
      });
      const confirmed = await post(REPLACE_CONFIRM, someone.session, {
        code: replacement.code(),
      });
      expect(confirmed.status).toBe(204);
      const session = await next(confirmed);
      expect(session.token).not.toBe(someone.session.token);
      for (const ended of [someone.session, other.session, third.session]) {
        expect((await me(ended)).status).toBe(401);
      }
      expect((await me(session)).status).toBe(200);
      // Enabled since the first set-up; the recovery codes stay valid.
      expect(await status(session)).toEqual({
        ...before,
        recoveryCodesLeft: 8,
      });
      expect(await eventsOf('auth.mfa.authenticatorReplaced', someone)).toEqual([
        {
          actor: someone.user.id,
          meta: expect.objectContaining({ ip: expect.any(String) }),
        },
      ]);

      clock.advance(30 * 1000);
      expect((await signInWithCode(someone.user, someone.app.code())).response.status).toBe(400);
      expect((await signInWithCode(someone.user, replacement.code())).response.status).toBe(200);
    });

    it('does not accept the code of the confirmation again', async () => {
      const someone = await person();
      const replacement = await start(someone);
      const code = replacement.code();
      expect((await post(REPLACE_CONFIRM, someone.session, { code })).status).toBe(204);
      expect((await signInWithCode(someone.user, code)).response.status).toBe(400);
    });

    it('answers 409 when none was started or the hour is over', async () => {
      const someone = await person();
      const nothing = await post(REPLACE_CONFIRM, someone.session, {
        code: '123456',
      });
      expect(nothing.status).toBe(409);
      const replacement = await start(someone);
      clock.advance(60 * MINUTE);
      const late = await post(REPLACE_CONFIRM, someone.session, {
        code: replacement.code(),
      });
      expect(late.status).toBe(409);
      expect(late.body).toMatchObject({
        code: ErrorCode.MFA_ENROLMENT_EXPIRED,
      });
      await optional.get(SecondFactorService).deleteUnconfirmed();
      const [row] = await dataSource.query(
        'SELECT replacement_secret, replacement_pepper_id FROM user_totp WHERE user_id = $1',
        [someone.user.id],
      );
      expect(row).toEqual({ replacement_secret: null, replacement_pepper_id: null });
      expect(await status(someone.session)).toMatchObject({ enabled: true });
    });
  });
});

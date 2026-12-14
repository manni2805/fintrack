import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
import {
  type BrowserSession,
  SAME_ORIGIN,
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

const PATH = '/api/auth/account/deletion';
const WRONG = 'not the current password';
let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

describe(`POST ${PATH} (B26)`, () => {
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let user: SeededUser;
  let session: BrowserSession;

  beforeAll(async () => {
    app = await createTestApp(
      testConfig(await createTestDatabase(), { registrationMode: 'open' }),
      [],
      { clock },
    );
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    // The instance is set up and has its admin.
    const admin = await seedUser(app, { email: 'admin@example.org' });
    await dataSource.query('UPDATE app_user SET is_instance_admin = true WHERE id = $1', [
      admin.id,
    ]);
  });

  beforeEach(async () => {
    clock.advance(15 * 60 * 1000);
    ipCounter += 1;
    user = await seedUser(app, { email: `delete-${ipCounter}@example.org` });
    session = await signIn(server, user, clientIp());
    await dataSource.query('DELETE FROM audit_event');
  });

  afterAll(async () => {
    await app.close();
  });

  const send = (path: string, body: object, by = session, ip?: string) =>
    request(server).post(path).set(withSession(by, ip)).send(body);
  const remove = (body: object = { currentPassword: user.password }, by = session, ip?: string) =>
    send(PATH, body, by, ip);
  const exists = async ({ id }: SeededUser = user) =>
    ((await dataSource.query('SELECT 1 FROM app_user WHERE id = $1', [id])) as unknown[]).length ===
    1;
  const login = async (credentials = user) => {
    const ip = clientIp();
    const { email, password } = credentials;
    return send('/api/auth/login', { email, password }, await fetchCsrf(server, { ip }), ip);
  };
  const failures = async () =>
    (await auditEvents(app, 'auth.account.deletionFailed')).map((event) => [
      event.actor_user_id,
      event.target_id,
      event.meta['reason'],
    ]);
  const passwordError = {
    currentPassword: { code: CURRENT_PASSWORD_INCORRECT, params: {} },
  };
  const codeError = { code: { code: MFA_CODE_INVALID, params: {} } };

  describe('without a second factor', () => {
    it('deletes the account and signs the browser out', async () => {
      const elsewhere = await signIn(server, user, clientIp());
      const bystander = await seedUser(app, { email: `bystander-${ipCounter}@example.org` });
      const response = await remove();
      expect(response.status).toBe(204);
      expect(response.headers['clear-site-data']).toBe('"cache"');
      expect(sessionCookieOf(response)).toBe('');
      expect(await exists()).toBe(false);
      for (const { token } of [session, elsewhere]) {
        const me = await request(server).get('/api/auth/me').set('Cookie', cookieHeader(token));
        expect(me.status).toBe(401);
      }
      const again = await login();
      expect(again.status).toBe(401);
      expect(again.body).toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
      expect(await exists(bystander)).toBe(true);
      expect((await login(bystander)).status).toBe(200);
      expect(await auditEvents(app, 'auth.account.deleted')).toEqual([
        expect.objectContaining({
          actor_user_id: null,
          target_id: user.id,
          meta: { ip: expect.any(String), endedSessions: 2 },
        }),
      ]);
    });

    it('refuses a wrong password and changes nothing', async () => {
      const response = await remove({ currentPassword: WRONG });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
      expect(response.body.errors).toEqual(passwordError);
      expect(sessionCookieOf(response)).toBeUndefined();
      expect(await exists()).toBe(true);
      expect(await failures()).toEqual([[null, user.id, 'wrong_password']]);
    });

    it('refuses every password for an account that has none, as the password change', async () => {
      await dataSource.query(
        `UPDATE app_user SET password_hash = NULL, password_pepper_id = NULL,
                             password_changed_at = NULL WHERE id = $1`,
        [user.id],
      );
      const response = await remove();
      expect(response.status).toBe(400);
      expect(response.body.errors).toEqual(passwordError);
      expect(await exists()).toBe(true);
    });

    it('does not mind a code that is not needed', async () => {
      expect((await remove({ currentPassword: user.password, code: '123456' })).status).toBe(204);
    });

    it('keeps the last instance admin, before it counts an attempt', async () => {
      await dataSource.query('UPDATE app_user SET is_instance_admin = (id = $1)', [user.id]);
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await remove({ currentPassword: WRONG });
        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: ErrorCode.LAST_INSTANCE_ADMIN });
      }
      expect((await remove()).status).toBe(409);
      expect(await exists()).toBe(true);
      const config = await request(server).get('/api/config');
      expect(config.body).toMatchObject({ setupRequired: false });
      // Back to the admin of the other tests.
      await dataSource.query(
        `UPDATE app_user SET is_instance_admin = (email = 'admin@example.org')`,
      );
    });
  });

  describe('with a second factor', () => {
    let authenticator: Authenticator;

    beforeEach(async () => {
      authenticator = await enrolAuthenticator(app, clock, user);
    });

    const proof = (code: string, currentPassword = user.password) => ({ currentPassword, code });

    it('needs password and code', async () => {
      const code = authenticator.code();
      // As for turning it off: without the right password the code is neither checked nor used up.
      expect((await remove(proof(code, WRONG))).body.errors).toEqual(passwordError);
      // The clock stands still; a moment later the second event sorts behind the first.
      clock.advance(1);
      expect((await remove(proof(authenticator.wrongCode()))).body.errors).toEqual(codeError);
      expect(await exists()).toBe(true);
      expect(await failures()).toEqual([
        [null, user.id, 'wrong_password'],
        [null, user.id, 'wrong_code'],
      ]);
      expect((await remove(proof(code))).status).toBe(204);
      expect(await exists()).toBe(false);
    });

    it('answers a missing code like turning it off, before it counts an attempt', async () => {
      const body = { currentPassword: user.password };
      const turnOff = await send('/api/me/mfa/turn-off', body);
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await remove(body);
        expect(response.status).toBe(400);
        expect(response.body).toEqual(turnOff.body);
      }
      expect(await exists()).toBe(true);
    });

    it('accepts a recovery code, and no used code', async () => {
      const [used, unused] = authenticator.recoveryCodes as [string, string];
      const regenerate = (code: string) => send('/api/me/mfa/replacement', proof(code));
      expect((await regenerate(used)).status).toBe(200);
      expect((await remove(proof(used))).body.errors).toEqual(codeError);
      const totp = authenticator.code();
      expect((await regenerate(totp)).status).toBe(200);
      expect((await remove(proof(totp))).body.errors).toEqual(codeError);
      expect((await remove(proof(unused))).status).toBe(204);
    });
  });

  describe('access and input', () => {
    it('needs a signed-in session, the CSRF token and the right origin', async () => {
      const body = { currentPassword: user.password };
      const anonymous = await fetchCsrf(server, { ip: clientIp() });
      expect((await remove(body, anonymous)).status).toBe(401);
      const refused = [
        { ...SAME_ORIGIN, Cookie: cookieHeader(session.token) },
        { ...withSession(session), Origin: 'https://evil.example' },
      ];
      for (const headers of refused) {
        const response = await request(server).post(PATH).set(headers).send(body);
        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      }
      expect(await exists()).toBe(true);
    });
  });
});

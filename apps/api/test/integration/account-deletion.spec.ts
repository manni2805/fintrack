import {
  CURRENT_PASSWORD_INCORRECT,
  ErrorCode,
  MFA_CODE_INVALID,
  type MeResponse,
} from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { householdLock, whileLocked } from './locks.js';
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
  seedHousehold,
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
  const changePassword = (by: BrowserSession) =>
    request(server)
      .put('/api/auth/password')
      .set(withSession(by))
      .send({ currentPassword: user.password, newPassword: 'a fresh and rather long passphrase' });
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

    it('lets the same address sign up again as a new user without old data', async () => {
      const shared = await seedHousehold(app, {
        members: [{ userId: user.id, role: 'admin' }, { userId: await someoneElse() }],
      });
      await dataSource.query(`UPDATE user_preferences SET theme = 'dark' WHERE user_id = $1`, [
        user.id,
      ]);
      expect((await remove()).status).toBe(204);
      const ip = clientIp();
      const signUp = await send(
        '/api/auth/register',
        { name: 'Neu', email: user.email, password: user.password, language: 'de' },
        await fetchCsrf(server, { ip }),
        ip,
      );
      expect(signUp.body).toEqual({ status: 'signedIn' });
      const response = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(sessionCookieOf(signUp)!));
      const me = response.body as MeResponse;
      expect(me.user.id).not.toBe(user.id);
      expect(me.preferences.theme).toBe('system');
      expect(me.households.map(({ isPrivate }) => isPrivate)).toEqual([true]);
      expect(me.households[0]!.id).not.toBe(user.householdId);
      const rows = await dataSource.query(
        'SELECT role FROM household_member WHERE household_id = $1',
        [shared],
      );
      expect(rows).toEqual([{ role: 'admin' }]);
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

    it('shares the limit of 5 codes with everything else that asks for one', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const path = attempt % 2 === 0 ? PATH : '/api/me/mfa/turn-off';
        expect((await send(path, proof(authenticator.wrongCode()))).status).toBe(400);
      }
      const response = await remove(proof(authenticator.code()));
      expect(response.status).toBe(429);
      expect(response.headers['retry-after']).toBeDefined();
      expect(await exists()).toBe(true);
    });
  });

  describe('limits of the current password', () => {
    it('shares 5 attempts per account with the password change', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const response =
          attempt % 2 === 0
            ? await remove({ currentPassword: WRONG }, session, clientIp())
            : await request(server)
                .put('/api/auth/password')
                .set(withSession(session, clientIp()))
                .send({
                  currentPassword: WRONG,
                  newPassword: 'a fresh and rather long passphrase',
                });
        expect(response.status).toBe(400);
      }
      const response = await remove(undefined, session, clientIp());
      expect(response.status).toBe(429);
      expect(response.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
      expect(await exists()).toBe(true);
    });

    it('allows 20 attempts from one address, whatever the account', async () => {
      const ip = clientIp();
      const statuses: number[] = [];
      for (let index = 0; index < 5; index += 1) {
        const someone = await seedUser(app, { email: `limit-${ipCounter}-${index}@example.org` });
        const theirs = await signIn(server, someone, clientIp());
        for (let attempt = 0; attempt < 4; attempt += 1) {
          statuses.push((await remove({ currentPassword: WRONG }, theirs, ip)).status);
        }
      }
      statuses.push((await remove(undefined, session, ip)).status);
      expect(statuses).toEqual([...Array<number>(20).fill(400), 429]);
      expect(await exists()).toBe(true);
    });
  });

  describe('access and input', () => {
    it.each([
      [{}, { currentPassword: 'IS_STRING' }],
      [{ currentPassword: 'x'.repeat(513) }, { currentPassword: 'MAX_LENGTH' }],
      [{ code: null }, { code: 'IS_STRING' }],
      [{ code: 'x'.repeat(65) }, { code: 'MAX_LENGTH' }],
      [{ userId: 'someone else' }, { userId: 'UNKNOWN_FIELD' }],
    ])('rejects %j', async (patch, codes) => {
      const body =
        Object.keys(patch).length === 0 ? {} : { currentPassword: user.password, ...patch };
      const response = await remove(body);
      expect(response.status).toBe(400);
      const errors = Object.entries(codes).map(([field, code]) => [
        field,
        expect.objectContaining({ code }),
      ]);
      expect(response.body.errors).toEqual(Object.fromEntries(errors));
      expect(await exists()).toBe(true);
    });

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

  describe('while something else happens to the account', () => {
    let shared: string;

    beforeEach(async () => {
      shared = await seedHousehold(app, {
        members: [{ userId: await someoneElse(), role: 'admin' }, { userId: user.id }],
      });
    });

    /** Deletes the account while the deletion waits for the shared household during `change`. */
    const deleteDuring = async (change: () => PromiseLike<{ status: number }>) => {
      let status = 0;
      const [response] = await whileLocked(
        dataSource,
        householdLock(shared),
        [() => remove()],
        async () => {
          status = (await change()).status;
        },
      );
      expect(status).toBe(204);
      return response!;
    };
    const expectKept = async (response: request.Response) => {
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
      expect(await exists()).toBe(true);
    };

    it('does not delete it with a password that was changed meanwhile', async () => {
      const elsewhere = await signIn(server, user, clientIp());
      await expectKept(await deleteDuring(() => changePassword(elsewhere)));
    });

    it('does not delete it when this session was ended elsewhere meanwhile', async () => {
      const elsewhere = await signIn(server, user, clientIp());
      const response = await deleteDuring(() =>
        request(server).delete('/api/me/sessions').set(withSession(elsewhere)),
      );
      await expectKept(response);
    });

    it('deletes it once for two requests at the same time', async () => {
      const responses = await whileLocked(dataSource, householdLock(shared), [
        () => remove(),
        () => remove(),
      ]);
      expect(responses.map(({ status }) => status).sort()).toEqual([204, 401]);
      expect(await auditEvents(app, 'auth.account.deleted')).toHaveLength(1);
    });

    it('waits for nobody who waits for it', async () => {
      const calls = (round: number) => {
        const headers = withSession(session);
        const call = (method: 'post' | 'patch' | 'delete', path: string, body?: object) =>
          request(server)[method](`/api${path}`).set(headers).send(body);
        return [
          call('patch', '/me/preferences', { activeHouseholdId: shared }),
          call('post', '/households', { name: `Neu ${round}` }),
          call('delete', '/me/sessions'),
          call('post', `/households/${shared}/leave`),
          remove(),
          call('patch', '/me/preferences', { activeHouseholdId: user.householdId }),
          call('patch', `/households/${user.householdId}`, { name: 'Meins' }),
          call('post', '/auth/logout'),
        ];
      };
      for (let round = 0; round < 5; round += 1) {
        const responses = await Promise.all(calls(round));
        expect(responses.map(({ status }) => status)).not.toContain(500);
        const next = await seedUser(app, { email: `round-${ipCounter}-${round}@example.org` });
        await dataSource.query(
          'INSERT INTO household_member (household_id, user_id, role) VALUES ($1, $2, $3)',
          [shared, next.id, 'member'],
        );
        user = next;
        session = await signIn(server, user, clientIp());
      }
    });
  });

  /** The id of a new user who keeps the account. */
  async function someoneElse(): Promise<string> {
    return (await seedUser(app, { email: `keeps-${++ipCounter}@example.org` })).id;
  }
});

import { randomUUID } from 'node:crypto';
import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { describeAdminAccess } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
import {
  type BrowserSession,
  type SeededUser,
  auditEvents,
  cookieHeader,
  fetchCsrf,
  makeAdministrator,
  sessionCookieOf,
  setDeactivated,
  withSession,
} from './support.js';

const PATH = '/api/admin/transfer';

/** Passing the role of the administrator on (B38, ADR 0030). */
describe('POST /api/admin/transfer', () => {
  const t = new AdminTestApp();
  let authenticator: Authenticator;
  let person: SeededUser;
  /** Further sessions, from before both had a second factor. */
  let elsewhere: BrowserSession;
  let personSession: BrowserSession;

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    t.clock.advance(15 * 60 * 1000);
    t.admin = await t.newUser('admin');
    await makeAdministrator(t.dataSource, t.admin.id);
    t.session = await t.signIn(t.admin);
    elsewhere = await t.signIn(t.admin);
    authenticator = await enrolAuthenticator(t.app, t.clock, t.admin);
    person = await t.newUser();
    personSession = await t.signIn(person);
    await enrolAuthenticator(t.app, t.clock, person);
    await t.dataSource.query('DELETE FROM audit_event');
    await t.dataSource.query('DELETE FROM rate_limit_counter');
  });

  const valid = () => ({
    userId: person.id,
    currentPassword: t.admin.password,
    code: authenticator.code(),
  });
  const transfer = (changes: Record<string, unknown> = {}) =>
    t.call({ method: 'post', path: PATH, body: { ...valid(), ...changes } });
  const administrator = async () =>
    (
      (await t.dataSource.query(
        'SELECT admin_user_id, updated_at, updated_by FROM instance_settings',
      )) as { admin_user_id: string; updated_at: Date; updated_by: string | null }[]
    )[0]!;
  const told = (userId: string) =>
    t.dataSource.query(
      'SELECT kind, household_id, params, target FROM notification WHERE user_id = $1',
      [userId],
    ) as Promise<unknown[]>;
  const removeFactor = async (userId: string) => {
    await t.dataSource.query('DELETE FROM user_recovery_code WHERE user_id = $1', [userId]);
    await t.dataSource.query('DELETE FROM user_totp WHERE user_id = $1', [userId]);
  };
  const me = (token: string) =>
    request(t.server).get('/api/auth/me').set('Cookie', cookieHeader(token));
  const expectAdministrator = async (token: string, expected: boolean) => {
    const response = await me(token);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ user: { isInstanceAdmin: expected } });
  };
  const expectError = (response: Response, status: number, code: string) => {
    expect(response.status).toBe(status);
    expect(response.body).toMatchObject({ code });
    expect(response.headers['cache-control']).toBe('no-store');
  };
  const expectFieldError = (response: Response, field: string, code: string) => {
    expectError(response, 400, ErrorCode.VALIDATION_FAILED);
    expect(response.body).toMatchObject({ errors: { [field]: { code } } });
  };
  /** The administrator is the same, nobody was told and no attempt was counted or recorded. */
  const expectNothingHappened = async () => {
    expect((await administrator()).admin_user_id).toBe(t.admin.id);
    expect([...(await told(t.admin.id)), ...(await told(person.id))]).toEqual([]);
    expect(await t.dataSource.query('SELECT action FROM audit_event')).toEqual([]);
    expect((await me(t.session.token)).status).toBe(200);
  };
  const expectNothingCounted = async () =>
    expect(await t.dataSource.query('SELECT 1 FROM rate_limit_counter')).toEqual([]);

  it('moves the role, tells both and records it', async () => {
    const response = await transfer();
    expect(response.status).toBe(204);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(await administrator()).toEqual({
      admin_user_id: person.id,
      updated_at: t.clock.now(),
      updated_by: t.admin.id,
    });
    const notice = (event: string) => ({
      kind: 'admin',
      household_id: null,
      params: { event },
      target: {},
    });
    expect(await told(person.id)).toEqual([notice('roleReceived')]);
    expect(await told(t.admin.id)).toEqual([notice('roleLost')]);
    expect(await auditEvents(t.app, 'admin.role.transferred')).toEqual([
      {
        actor_user_id: t.admin.id,
        household_id: null,
        target_type: 'app_user',
        target_id: person.id,
        meta: { ip: expect.any(String), origin: 'admin' },
      },
    ]);
  });

  it('replaces the session of the request and keeps all others', async () => {
    const token = sessionCookieOf(await transfer());
    expect(token).toBeDefined();
    expect(token).not.toBe(t.session.token);
    expect((await me(t.session.token)).status).toBe(401);
    const next = await fetchCsrf(t.server, { token: token! });
    expect(next.token).toBe(token);
    expect(next.csrfToken).not.toBe(t.session.csrfToken);
    expect(
      await t.dataSource.query(
        `SELECT auth_method, reauthenticated_at FROM user_session
          WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
        [t.admin.id],
      ),
    ).toEqual([{ auth_method: 'password', reauthenticated_at: t.clock.now() }]);

    // The role is read at every request, so nobody has to sign in again.
    await expectAdministrator(next.token, false);
    await expectAdministrator(elsewhere.token, false);
    await expectAdministrator(personSession.token, true);
    const list = { method: 'get', path: '/api/admin/users' } as const;
    expectError(await t.call(list, next), 403, ErrorCode.FORBIDDEN);
    const users = (await t.call(list, personSession)).body as {
      id: string;
      isInstanceAdmin: boolean;
    }[];
    expect(users.filter((user) => user.isInstanceAdmin).map(({ id }) => id)).toEqual([person.id]);
  });

  it('takes a recovery code, once, and an id in capital letters', async () => {
    const code = authenticator.recoveryCodes[0]!;
    expect((await transfer({ code, userId: person.id.toUpperCase() })).status).toBe(204);
    expect((await administrator()).admin_user_id).toBe(person.id);
    expect(
      await t.dataSource.query(
        'SELECT 1 FROM user_recovery_code WHERE user_id = $1 AND used_at IS NOT NULL',
        [t.admin.id],
      ),
    ).toHaveLength(1);
  });

  it('lets only the previous administrator delete the account afterwards', async () => {
    const token = sessionCookieOf(await transfer())!;
    const previous = await fetchCsrf(t.server, { token });
    t.clock.advance(30_000);
    const remove = (session: BrowserSession, body: Record<string, unknown>) =>
      request(t.server).post('/api/auth/account/deletion').set(withSession(session)).send(body);
    const refused = await remove(personSession, { currentPassword: person.password });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: ErrorCode.LAST_INSTANCE_ADMIN });
    const { currentPassword, code } = valid();
    expect((await remove(previous, { currentPassword, code })).status).toBe(204);
    expect(await administrator()).toMatchObject({ admin_user_id: person.id, updated_by: null });
  });

  it.each([
    ['userId', undefined, 'IS_UUID'],
    ['userId', 'not-a-uuid', 'IS_UUID'],
    ['currentPassword', undefined, 'IS_STRING'],
    ['code', undefined, 'IS_STRING'],
    ['code', '1'.repeat(65), 'MAX_LENGTH'],
    ['email', 'erika@example.org', 'UNKNOWN_FIELD'],
  ])('refuses %s = %s', async (field, value, code) => {
    expectFieldError(await transfer({ [field]: value }), field, code);
    await expectNothingHappened();
    await expectNothingCounted();
  });

  it('needs a second factor of the administrator, before anything is counted', async () => {
    const body = valid();
    expectError(
      await t.whileProving(
        () => removeFactor(t.admin.id),
        () => transfer(body),
      ),
      409,
      ErrorCode.MFA_NOT_ENABLED,
    );
    await expectNothingHappened();
    await t.dataSource.query('DELETE FROM rate_limit_counter');
    expectError(await transfer({ currentPassword: 'wrong' }), 409, ErrorCode.MFA_NOT_ENABLED);
    await expectNothingHappened();
    await expectNothingCounted();
  });

  describe('to somebody who cannot get the role', () => {
    const expectInvalid = (response: Response) =>
      expectError(response, 409, ErrorCode.TRANSFER_TARGET_INVALID);

    it.each<[string, () => unknown]>([
      ['an unknown id', () => randomUUID()],
      ['the own id', () => t.admin.id],
      ['the own id in capital letters', () => t.admin.id.toUpperCase()],
      ['a deactivated account', () => setDeactivated(t.dataSource, person.id)],
      ['an account without a second factor', () => removeFactor(person.id)],
      [
        'an account that has not confirmed one',
        () =>
          t.dataSource.query(
            'UPDATE user_totp SET confirmed_at = NULL, last_step = NULL WHERE user_id = $1',
            [person.id],
          ),
      ],
    ])('says so before the password: %s', async (_, prepare) => {
      const id = await prepare();
      const userId = typeof id === 'string' ? id : person.id;
      expectInvalid(await transfer({ userId, currentPassword: 'wrong' }));
      await expectNothingHappened();
      await expectNothingCounted();
    });

    it('looks again under the locks and uses up no code', async () => {
      const body = valid();
      const response = await t.whileProving(
        () => setDeactivated(t.dataSource, person.id),
        () => transfer(body),
      );
      expectInvalid(response);
      expect(sessionCookieOf(response)).toBeUndefined();
      await expectNothingHappened();
      await setDeactivated(t.dataSource, person.id, false);
      expect((await transfer(body)).status).toBe(204);
    });
  });

  describe('the proof', () => {
    const failure = (reason: string) => ({
      actor_user_id: null,
      household_id: null,
      target_type: 'app_user',
      target_id: person.id,
      meta: { ip: expect.any(String), reason, action: 'transfer' },
    });

    it('refuses a wrong password and a wrong code, and records both', async () => {
      const wrongPassword = await transfer({ currentPassword: 'wrong' });
      expectFieldError(wrongPassword, 'currentPassword', CURRENT_PASSWORD_INCORRECT);
      // Events of the same moment have no order.
      t.clock.advance(1);
      const wrongCode = await transfer({ code: authenticator.wrongCode() });
      expectFieldError(wrongCode, 'code', MFA_CODE_INVALID);
      expect(await auditEvents(t.app, 'admin.proof.failed')).toEqual([
        failure('wrong_password'),
        failure('wrong_code'),
      ]);
      expect((await administrator()).admin_user_id).toBe(t.admin.id);
      expect(await told(person.id)).toEqual([]);
      expect((await transfer()).status).toBe(204);
    });

    it('shares the limit of the password', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) await transfer({ currentPassword: 'wrong' });
      expectError(await transfer(), 429, ErrorCode.RATE_LIMITED);
      expect((await administrator()).admin_user_id).toBe(t.admin.id);
    });

    it('counts for nothing if the session ended meanwhile', async () => {
      const response = await t.whileProving(
        () => t.dataSource.query('DELETE FROM user_session WHERE user_id = $1', [t.admin.id]),
        () => transfer(),
      );
      expectError(response, 401, ErrorCode.UNAUTHENTICATED);
      expect((await administrator()).admin_user_id).toBe(t.admin.id);
    });
  });

  describeAdminAccess(t, 'transfer the role', () => ({
    method: 'post',
    path: PATH,
    body: valid(),
  }));
});

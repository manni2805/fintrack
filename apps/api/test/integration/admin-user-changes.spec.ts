import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminTestApp } from './admin-support.js';
import { type RowLock, whileLocked } from './locks.js';
import { enrolAuthenticator } from './mfa-support.js';
import { controllerRoutes } from './routes.js';
import {
  SAME_ORIGIN,
  type SeededUser,
  auditEvents,
  cookieHeader,
  makeAdministrator,
} from './support.js';

const SETTINGS_LOCK: RowLock = ['SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE', []];

/** Every change of a user by the administrator, by the last part of its path. */
const CHANGES = [
  'activate',
  'deactivate',
  'deletion',
  'mfa-reset',
  'password-reset-link',
  'sign-out',
];
/** Those that need the password of the administrator. */
const PROVEN = ['deletion', 'mfa-reset', 'password-reset-link'];

/** What holds for every change, whatever it does (ADR 0030). */
describe('the changes of the administrator', () => {
  const t = new AdminTestApp();
  let person: SeededUser;

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    await makeAdministrator(t.dataSource, t.admin.id);
    person = await t.newUser();
    await t.dataSource.query('DELETE FROM audit_event');
  });

  const everything = async (userId: string) =>
    JSON.stringify([
      await t.dataSource.query('SELECT * FROM app_user WHERE id = $1', [userId]),
      await t.dataSource.query('SELECT * FROM user_session WHERE user_id = $1', [userId]),
      await t.dataSource.query('SELECT * FROM password_reset_token WHERE user_id = $1', [userId]),
      await t.dataSource.query('SELECT action, target_id FROM audit_event'),
    ]);

  it('are all in the table of this test', () => {
    const paths = controllerRoutes(t.app)
      .map(({ name }) => name)
      .filter((name) => name.startsWith('POST /api/admin/users'));
    expect(paths.sort()).toEqual(CHANGES.map((name) => `POST /api/admin/users/:userId/${name}`));
  });

  describe.each(CHANGES)('%s', (action) => {
    const body = { currentPassword: 'a long and quiet morning by the lake' };
    const send = (userId = person.id, session = t.session) =>
      t.post(userId, action, PROVEN.includes(action) ? body : {}, session);
    // Without it there is nothing to reset, which is answered first.
    beforeEach(async () => {
      if (action === 'mfa-reset') await enrolAuthenticator(t.app, t.clock, person);
    });
    const expectError = (
      response: { status: number; body: unknown },
      status: number,
      code: string,
    ) => {
      expect(response.status).toBe(status);
      expect(response.body).toMatchObject({ code });
    };

    it('needs a session and the CSRF token', async () => {
      const before = await everything(person.id);
      const path = `/api/admin/users/${person.id}/${action}`;
      const anonymous = await request(t.server).post(path).set(SAME_ORIGIN).send(body);
      expectError(anonymous, 401, ErrorCode.UNAUTHENTICATED);
      const forged = await request(t.server)
        .post(path)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(t.session.token) })
        .send(body);
      expectError(forged, 403, ErrorCode.CSRF_INVALID);
      expect(await everything(person.id)).toBe(before);
    });

    it('is refused to everybody else, the previous administrator too', async () => {
      const other = await t.signIn(await t.newUser('other'));
      const before = await everything(person.id);
      expectError(await send(person.id, other), 403, ErrorCode.FORBIDDEN);
      await makeAdministrator(t.dataSource, (await t.newUser('next')).id);
      expectError(await send(), 403, ErrorCode.FORBIDDEN);
      expect(await everything(person.id)).toBe(before);
    });

    it('notices that the role moved while it waited', async () => {
      const next = await t.newUser('next');
      const before = await everything(person.id);
      const [response] = await whileLocked(t.dataSource, SETTINGS_LOCK, [() => send()], (runner) =>
        runner.query('UPDATE instance_settings SET admin_user_id = $1', [next.id]),
      );
      expectError(response!, 403, ErrorCode.FORBIDDEN);
      expect(await everything(person.id)).toBe(before);
    });

    it('is refused for the own account, and nothing is counted', async () => {
      // The first request may note that the session is in use.
      await send(t.admin.id);
      await t.dataSource.query('DELETE FROM rate_limit_counter');
      const before = await everything(t.admin.id);
      expectError(await send(t.admin.id), 403, ErrorCode.FORBIDDEN);
      expectError(await send(t.admin.id.toUpperCase()), 403, ErrorCode.FORBIDDEN);
      expect(await everything(t.admin.id)).toBe(before);
      expect(await t.dataSource.query('SELECT 1 FROM rate_limit_counter')).toEqual([]);
    });

    it.each([randomUUID(), 'not-a-uuid'])('answers 404 for %s', async (id) => {
      expectError(await send(id), 404, ErrorCode.NOT_FOUND);
      expect(await auditEvents(t.app, 'admin.proof.failed')).toEqual([]);
    });
  });
});

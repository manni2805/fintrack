import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { AdminTestApp } from './admin-support.js';
import { type RowLock, whileLocked } from './locks.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  auditEvents,
  fetchCsrf,
  seedHousehold,
  sessionCookieOf,
  setDeactivated,
  withSession,
} from './support.js';

/** Deactivating, activating and signing out a user (S32, ADR 0030). */
describe('the access of a user', () => {
  const t = new AdminTestApp();
  let person: SeededUser;

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    person = await t.newUser();
    await t.dataSource.query('DELETE FROM audit_event');
  });

  const login = async (user = person) =>
    request(t.server)
      .post('/api/auth/login')
      .set(withSession(await fetchCsrf(t.server, { ip: t.ip() })))
      .send({ email: user.email, password: user.password });
  const deactivatedAt = async () => {
    const [row] = (await t.dataSource.query('SELECT deactivated_at FROM app_user WHERE id = $1', [
      person.id,
    ])) as { deactivated_at: Date | null }[];
    return row?.deactivated_at;
  };
  const links = () =>
    t.dataSource.query('SELECT origin FROM password_reset_token WHERE user_id = $1', [person.id]);
  const createLink = (origin: 'self' | 'cli') =>
    t.app.get(PasswordResetLinks).create({ userId: person.id, origin });
  const event = (meta: Record<string, unknown> = {}) => ({
    actor_user_id: t.admin.id,
    household_id: null,
    target_type: 'app_user',
    target_id: person.id,
    meta: { ip: expect.any(String), ...meta },
  });

  describe('deactivate', () => {
    it('signs the person out everywhere, ends their links and keeps their data', async () => {
      await t.signIn(person);
      const session = await t.signIn(person);
      await createLink('self');
      await createLink('cli');
      const household = await seedHousehold(t.app, {
        members: [
          { userId: t.admin.id, role: 'admin' },
          { userId: person.id, canEdit: true },
        ],
      });

      const response = await t.post(person.id, 'deactivate');
      expect(response.status).toBe(204);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(await deactivatedAt()).toEqual(t.clock.now());
      expect(await t.sessionsOf(person.id)).toEqual([]);
      expect(await links()).toEqual([]);
      expect(await auditEvents(t.app, 'admin.user.deactivated')).toEqual([
        event({ endedSessions: 2 }),
      ]);
      expect(
        await t.dataSource.query(
          'SELECT role, can_edit FROM household_member WHERE household_id = $1 AND user_id = $2',
          [household, person.id],
        ),
      ).toEqual([{ role: 'member', can_edit: true }]);

      const after = await request(t.server).get('/api/auth/me').set(withSession(session));
      expect(after.status).toBe(401);
      expect((await login()).body).toMatchObject({ code: ErrorCode.ACCOUNT_DEACTIVATED });
    });

    it('ends a sign-in that waits for its second factor', async () => {
      const authenticator = await enrolAuthenticator(t.app, t.clock, person);
      const pending = await fetchCsrf(t.server, { token: sessionCookieOf(await login()) });
      expect((await t.post(person.id, 'deactivate')).status).toBe(204);
      const verify = await request(t.server)
        .post('/api/auth/mfa/verify')
        .set(withSession(pending))
        .send({ code: authenticator.code() });
      expect(verify.status).toBe(403);
      expect(await t.sessionsOf(person.id)).toEqual([]);
      expect(await auditEvents(t.app, 'admin.user.deactivated')).toEqual([
        event({ endedSessions: 0 }),
      ]);
    });

    it('changes and records nothing the second time', async () => {
      await t.post(person.id, 'deactivate');
      const first = await deactivatedAt();
      t.clock.advance(60_000);
      expect((await t.post(person.id, 'deactivate')).status).toBe(204);
      expect(await deactivatedAt()).toEqual(first);
      expect(await auditEvents(t.app, 'admin.user.deactivated')).toHaveLength(1);
    });

    it('makes an active member the manager of a shared household', async () => {
      const heir = await t.newUser('heir');
      const household = await seedHousehold(t.app, {
        members: [{ userId: person.id, role: 'admin' }, { userId: heir.id }],
      });
      await t.post(person.id, 'deactivate');
      await t.post(person.id, 'activate');
      expect(
        await t.dataSource.query(
          'SELECT role FROM household_member WHERE household_id = $1 ORDER BY joined_at',
          [household],
        ),
      ).toEqual([{ role: 'admin' }, { role: 'admin' }]);
      expect(await auditEvents(t.app, 'household.member.updated')).toEqual([
        {
          actor_user_id: null,
          household_id: household,
          target_type: 'app_user',
          target_id: heir.id,
          meta: { role: 'admin', reason: 'accountDeactivated' },
        },
      ]);
    });

    it('leaves nothing behind that a sign-in or a link at the same moment made', async () => {
      const userLock: RowLock = ['SELECT 1 FROM app_user WHERE id = $1 FOR UPDATE', [person.id]];
      const outcomes = await whileLocked<unknown>(t.dataSource, userLock, [
        async () => (await login()).status,
        async () => (await t.post(person.id, 'deactivate')).status,
        () =>
          createLink('cli').then(
            () => 'link',
            (error: Error) => error.name,
          ),
      ]);
      expect([200, 403]).toContain(outcomes[0]);
      expect(outcomes[1]).toBe(204);
      expect(['link', 'AccountDeactivatedError']).toContain(outcomes[2]);
      expect(await t.sessionsOf(person.id)).toEqual([]);
      expect(await links()).toEqual([]);
    });
  });

  describe('activate', () => {
    it('lets the person sign in again and gives no session and no link back', async () => {
      await t.signIn(person);
      await createLink('cli');
      await t.post(person.id, 'deactivate');
      expect((await t.post(person.id, 'activate')).status).toBe(204);
      expect(await deactivatedAt()).toBeNull();
      expect(await t.sessionsOf(person.id)).toEqual([]);
      expect(await links()).toEqual([]);
      expect(await auditEvents(t.app, 'admin.user.activated')).toEqual([event()]);
      expect((await login()).status).toBe(200);
    });

    it('records nothing for an active account', async () => {
      expect((await t.post(person.id, 'activate')).status).toBe(204);
      expect(await auditEvents(t.app, 'admin.user.activated')).toEqual([]);
    });
  });

  describe('sign-out', () => {
    it('ends every session and pending sign-in of the person', async () => {
      await t.signIn(person);
      await enrolAuthenticator(t.app, t.clock, person);
      await login();
      expect((await t.post(person.id, 'sign-out')).status).toBe(204);
      expect(await t.sessionsOf(person.id)).toEqual([]);
      expect(await auditEvents(t.app, 'auth.session.ended')).toEqual([event({ endedSessions: 1 })]);
      // The account itself is as it was.
      expect((await login()).status).toBe(200);
    });

    it('records nothing if there is nothing to end', async () => {
      expect((await t.post(person.id, 'sign-out')).status).toBe(204);
      expect(await auditEvents(t.app, 'auth.session.ended')).toEqual([]);
    });

    it('works for a deactivated account', async () => {
      await setDeactivated(t.dataSource, person.id);
      expect((await t.post(person.id, 'sign-out')).status).toBe(204);
    });
  });
});

import type { AdminLogAction, AdminLogEntry } from '@fintrack/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOGGED_ACTIONS } from '../../src/admin/log/logged-actions.js';
import { AUDIT_ACTIONS, AUDIT_RETENTION_DAYS } from '../../src/audit/audit.service.js';
import { describeAdminAccess } from './admin-access-tests.js';
import { LOG_PATH, type SeededEvent, idsOf, readLog, seedEvent } from './admin-log-support.js';
import { AdminTestApp } from './admin-support.js';
import { type SeededUser, seedHousehold } from './support.js';

const IP = '2001:db8::7';
const HOUSEHOLD_NAME = 'Wohngemeinschaft Seeblick';

/** The log of the administration (S35, B37, ADR 0030). */
describe('the log of the administrator', () => {
  const t = new AdminTestApp();
  let person: SeededUser;
  let admin: { id: string; name: string };
  let somebody: { id: string; name: string };

  beforeAll(async () => {
    await t.start();
    person = await t.newUser();
    await t.dataSource.query("UPDATE app_user SET name = 'Lena Beispiel' WHERE id = $1", [
      person.id,
    ]);
    admin = { id: t.admin.id, name: 'Max Mustermann' };
    somebody = { id: person.id, name: 'Lena Beispiel' };
  });
  afterAll(() => t.app.close());
  beforeEach(() => t.dataSource.query('DELETE FROM audit_event'));

  const seed = (event: SeededEvent) => seedEvent(t, event);
  /** The only entry there is, without what every entry has. */
  const entryOf = async (event: SeededEvent) => {
    const id = await seed(event);
    const { items } = await readLog(t);
    expect(items).toHaveLength(1);
    const { id: shown, occurredAt, action, ...entry } = items[0]!;
    expect({ shown, occurredAt, action }).toEqual({
      shown: id,
      occurredAt: t.clock.now().toISOString(),
      action: event.action,
    });
    return entry;
  };

  describeAdminAccess(t, 'read the log', () => ({ method: 'get', path: LOG_PATH }));

  describe('what an entry says', () => {
    type Expected = Partial<Omit<AdminLogEntry, 'id' | 'occurredAt' | 'action'>>;
    const byAdmin = () => ({ actor: t.admin.id, meta: { ip: IP } });
    const target = (): [string, string] => ['app_user', person.id];
    const change = { registrationMode: { from: 'invite', to: 'open' } } as const;

    /** Every event as FinTrack records it, and what the administrator sees of it. */
    const EVENTS: Record<AdminLogAction, () => [Omit<SeededEvent, 'action'>, Expected]> = {
      'auth.signIn.succeeded': () => [
        { actor: person.id, meta: { ip: IP } },
        { subject: somebody, actor: somebody },
      ],
      'auth.signIn.failed': () => [
        { target: target(), meta: { ip: IP, reason: 'wrong_password' } },
        { subject: somebody },
      ],
      'auth.mfa.failed': () => [
        { target: target(), meta: { ip: IP, reason: 'wrong_code', step: 'signIn' } },
        { subject: somebody },
      ],
      'auth.signUp': () => [
        { actor: person.id, target: ['app_invitation', randomUUID()], meta: { ip: IP, via: 'x' } },
        { subject: somebody, actor: somebody },
      ],
      'setup.completed': () => [byAdmin(), { subject: admin, actor: admin }],
      'auth.account.deleted': () => [
        { ...byAdmin(), target: target() },
        { subject: somebody, actor: admin },
      ],
      'admin.user.deactivated': () => [
        { ...byAdmin(), target: target() },
        { subject: somebody, actor: admin },
      ],
      'admin.user.activated': () => [
        { ...byAdmin(), target: target() },
        { subject: somebody, actor: admin },
      ],
      'auth.password.resetLinkCreated': () => [
        { actor: t.admin.id, target: target(), meta: { ip: IP, origin: 'admin' } },
        { subject: somebody, actor: admin, origin: 'admin' },
      ],
      'auth.mfa.reset': () => [
        { target: target(), meta: { origin: 'cli', endedSessions: 2 } },
        { subject: somebody, origin: 'cli', ip: null },
      ],
      'auth.session.ended': () => [
        { ...byAdmin(), target: target() },
        { subject: somebody, actor: admin },
      ],
      'admin.registration.updated': () => [
        { actor: t.admin.id, meta: { ip: IP, ...change } },
        { actor: admin, changes: change },
      ],
      'invitation.app.created': () => [
        {
          actor: t.admin.id,
          target: ['app_invitation', randomUUID()],
          meta: { ip: IP, origin: 'admin', boundToEmail: true },
        },
        { actor: admin, origin: 'admin' },
      ],
      'invitation.app.revoked': () => [
        { ...byAdmin(), target: ['app_invitation', randomUUID()] },
        { actor: admin },
      ],
      'admin.role.transferred': () => [
        { target: target(), meta: { origin: 'cli', previousAdminId: t.admin.id } },
        { subject: somebody, origin: 'cli', ip: null },
      ],
      'admin.mail.tested': () => [byAdmin(), { actor: admin }],
    };

    it.each(Object.keys(LOGGED_ACTIONS) as AdminLogAction[])('%s', async (action) => {
      const [event, expected] = EVENTS[action]();
      expect(await entryOf({ action, ...event })).toEqual({
        subject: null,
        actor: null,
        origin: null,
        ip: IP,
        changes: null,
        ...expected,
      });
    });

    it('nobody, for a failed sign-in without an account', async () => {
      const meta = { ip: IP, reason: 'unknown_account' };
      expect(await entryOf({ action: 'auth.signIn.failed', meta })).toMatchObject({
        subject: null,
        actor: null,
      });
    });

    it('an account without a name after it is deleted, as the target and as the actor', async () => {
      const gone = await t.newUser('gone');
      await seed({ action: 'auth.signIn.succeeded', actor: gone.id });
      await seed({ action: 'auth.signIn.failed', target: ['app_user', gone.id] });
      await t.dataSource.query('DELETE FROM household WHERE id = $1', [gone.householdId]);
      await t.dataSource.query('DELETE FROM app_user WHERE id = $1', [gone.id]);
      const { items } = await readLog(t);
      const byAction = new Map(items.map((item) => [item.action, item]));
      expect(byAction.get('auth.signIn.succeeded')).toMatchObject({ subject: null, actor: null });
      expect(byAction.get('auth.signIn.failed')).toMatchObject({
        subject: { id: gone.id, name: null },
        actor: null,
      });
    });

    it('what the administrator really did', async () => {
      const path = '/api/admin/registration';
      const body = { registrationMode: 'closed', householdInviteSignup: true };
      expect((await t.call({ method: 'patch', path, body })).status).toBe(200);
      await t.signIn(person);
      expect((await t.post(person.id, 'sign-out')).status).toBe(204);
      const { items } = await readLog(t);
      const ip = expect.any(String) as string;
      expect(items.find(({ action }) => action === 'admin.registration.updated')).toMatchObject({
        subject: null,
        actor: admin,
        ip,
        changes: {
          registrationMode: { from: 'invite', to: 'closed' },
          householdInviteSignup: { from: false, to: true },
        },
      });
      expect(items.find(({ action }) => action === 'auth.session.ended')).toMatchObject({
        subject: somebody,
        actor: admin,
        ip,
      });
    });
  });

  describe('what it never says', () => {
    it.each<[string, SeededEvent]>([
      [
        'a wrong password for the second factor',
        { action: 'auth.mfa.failed', meta: { reason: 'wrong_password' } },
      ],
      [
        'a second factor that cannot be read',
        { action: 'auth.mfa.failed', meta: { reason: 'unreadable_secret' } },
      ],
      [
        'a reset link that somebody asked for',
        { action: 'auth.password.resetLinkCreated', meta: { origin: 'self' } },
      ],
      ['a reset link of unknown origin', { action: 'auth.password.resetLinkCreated' }],
      [
        'one session that somebody ended',
        { action: 'auth.session.ended', target: ['user_session', randomUUID()] },
      ],
      ['a session without a target', { action: 'auth.session.ended' }],
    ])('%s', async (_, event) => {
      await seed(event);
      expect((await readLog(t)).items).toEqual([]);
    });

    it('a reset link from the command line is shown', async () => {
      const meta = { origin: 'cli' };
      expect(await entryOf({ action: 'auth.password.resetLinkCreated', meta })).toMatchObject({
        actor: null,
        origin: 'cli',
      });
    });

    it('any other event, however much it looks like one of the list', async () => {
      const household = await seedHousehold(t.app, {
        name: HOUSEHOLD_NAME,
        members: [{ userId: person.id, role: 'admin' }],
      });
      for (const action of AUDIT_ACTIONS) {
        await seed({
          action,
          actor: person.id,
          householdId: household,
          target: ['app_user', person.id],
          meta: { origin: 'admin', reason: 'wrong_code', name: HOUSEHOLD_NAME },
        });
      }
      const response = await t.call({ method: 'get', path: LOG_PATH });
      const { items } = response.body as { items: AdminLogEntry[] };
      expect(items.map(({ action }) => action).sort()).toEqual(Object.keys(LOGGED_ACTIONS).sort());
      for (const secret of [HOUSEHOLD_NAME, household, 'wrong_code', 'reason', 'meta']) {
        expect(response.text).not.toContain(secret);
      }
    });

    it('an event past the retention that is not deleted yet', async () => {
      const limit = t.clock.now().getTime() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
      const kept = await seed({ action: 'auth.signIn.failed', at: new Date(limit) });
      await seed({ action: 'auth.signIn.failed', at: new Date(limit - 1) });
      expect(idsOf(await readLog(t))).toEqual([kept]);
    });
  });

  describe('values of the wrong type', () => {
    it.each<[string, unknown]>([
      ['objects', { ip: { v4: '192.0.2.1' }, origin: { cli: true } }],
      ['numbers', { ip: 7, origin: 7 }],
      ['null', { ip: null, origin: null }],
      ['another origin', { origin: 'self' }],
      ['a text instead of an object', 'cli'],
      ['a list', ['ip', 'origin']],
      ['nothing', null],
    ])('become null: %s', async (_, meta) => {
      expect(await entryOf({ action: 'auth.mfa.reset', meta })).toMatchObject({
        ip: null,
        origin: null,
      });
    });

    it.each<[string, unknown, AdminLogEntry['changes']]>([
      ['no change', { ip: IP }, null],
      ['a text', { registrationMode: 'open' }, null],
      ['an unknown mode', { registrationMode: { from: 'invite', to: 'secret' } }, null],
      ['half a change', { householdInviteSignup: { to: true } }, null],
      [
        'only one that fits',
        {
          registrationMode: { from: 1, to: 2 },
          householdInviteSignup: { from: true, to: false, by: 1 },
        },
        { householdInviteSignup: { from: true, to: false } },
      ],
    ])('leave out a change of the settings: %s', async (_, meta, changes) => {
      expect(await entryOf({ action: 'admin.registration.updated', meta })).toMatchObject({
        changes,
      });
    });

    it('are changes for the settings only', async () => {
      const meta = { registrationMode: { from: 'invite', to: 'open' } };
      expect(await entryOf({ action: 'admin.user.activated', meta })).toMatchObject({
        changes: null,
      });
    });
  });
});

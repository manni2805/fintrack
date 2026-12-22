import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import { AdminTestApp } from './admin-support.js';
import { householdLock, whileLocked } from './locks.js';
import {
  type BrowserSession,
  type SeededMember,
  type SeededUser,
  auditEvents,
  seedHousehold,
  setDeactivated,
  withSession,
} from './support.js';

/** What deactivating and activating a user does in their shared households (ADR 0011, ADR 0030). */
describe('the shared households of a user', () => {
  const t = new AdminTestApp();
  let person: SeededUser;
  let other: SeededUser;

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    person = await t.newUser();
    other = await t.newUser('other');
    await t.dataSource.query('DELETE FROM audit_event');
  });

  const household = (...members: [SeededUser, SeededMember['role']][]) =>
    seedHousehold(t.app, { members: members.map(([{ id }, role]) => ({ userId: id, role })) });
  const invite = (householdId: string, by: SeededUser) =>
    t.app.get(HouseholdInvitationsService).create(householdId, by.id, { canEdit: true });
  const open = async (householdId: string) =>
    (
      (await t.dataSource.query(
        `SELECT id FROM household_invitation
          WHERE household_id = $1 AND revoked_at IS NULL AND accepted_at IS NULL`,
        [householdId],
      )) as { id: string }[]
    ).map(({ id }) => id);

  describe('activating somebody', () => {
    const managers = async (householdId: string) =>
      (
        (await t.dataSource.query(
          `SELECT user_id FROM household_member WHERE household_id = $1 AND role = 'admin'`,
          [householdId],
        )) as { user_id: string }[]
      )
        .map(({ user_id }) => user_id)
        .sort();
    const ids = (...users: SeededUser[]) => users.map(({ id }) => id).sort();
    const activate = async () => {
      await setDeactivated(t.dataSource, person.id);
      expect((await t.post(person.id, 'activate')).status).toBe(204);
    };
    const promotions = () => auditEvents(t.app, 'household.member.updated');

    it('makes them a manager where nobody active is one', async () => {
      const third = await t.newUser('third');
      const hid = await household([other, 'admin'], [person, 'member'], [third, 'member']);
      await setDeactivated(t.dataSource, other.id);
      await setDeactivated(t.dataSource, third.id);
      await t.dataSource.query(
        'UPDATE household_member SET can_edit = false WHERE household_id = $1',
        [hid],
      );
      await activate();
      expect(await managers(hid)).toEqual(ids(other, person));
      expect(await promotions()).toEqual([
        {
          actor_user_id: null,
          household_id: hid,
          target_type: 'app_user',
          target_id: person.id,
          meta: { role: 'admin', reason: 'accountActivated' },
        },
      ]);
      expect(
        await t.dataSource.query(
          'SELECT can_edit FROM household_member WHERE household_id = $1 AND user_id = $2',
          [hid, person.id],
        ),
      ).toEqual([{ can_edit: false }]);
      const told = (await t.dataSource.query(
        'SELECT user_id, params FROM notification WHERE household_id = $1 ORDER BY user_id',
        [hid],
      )) as { user_id: string; params: unknown }[];
      expect(told.map(({ user_id }) => user_id)).toEqual(ids(other, third));
      expect(told[0]!.params).toMatchObject({ change: 'role', role: 'admin' });
      expect(JSON.stringify(told)).not.toMatch(/activated/i);
    });

    it('changes no role where somebody active manages, or where they are a manager', async () => {
      const managed = await household([other, 'admin'], [person, 'member']);
      const own = await household([person, 'admin']);
      await activate();
      expect(await managers(managed)).toEqual([other.id]);
      expect(await managers(own)).toEqual([person.id]);
      expect(await promotions()).toEqual([]);
    });

    it('leaves a manager when both members change at the same moment', async () => {
      const hid = await household([other, 'admin'], [person, 'member']);
      await setDeactivated(t.dataSource, person.id);
      const statuses = await whileLocked(t.dataSource, householdLock(hid), [
        async () => (await t.post(person.id, 'activate')).status,
        async () => (await t.post(other.id, 'deactivate')).status,
      ]);
      expect(statuses).toEqual([204, 204]);
      expect(await managers(hid)).toEqual(ids(other, person));
    });
  });

  describe('open invitations when the sender is deactivated', () => {
    it('are revoked in every shared household, and stay revoked', async () => {
      const promoting = await household([person, 'admin'], [other, 'member']);
      const managed = await household([person, 'admin'], [other, 'admin']);
      const alone = await household([person, 'admin']);
      const own = [];
      for (const id of [promoting, managed, alone]) own.push(await invite(id, person));
      const colleague = await invite(managed, other);

      expect((await t.post(person.id, 'deactivate')).status).toBe(204);
      expect(await open(promoting)).toEqual([]);
      expect(await open(managed)).toEqual([colleague.id]);
      expect(await open(alone)).toEqual([]);
      const events = await auditEvents(t.app, 'invitation.household.revoked');
      expect(events).toHaveLength(3);
      expect(events).toEqual(
        expect.arrayContaining(
          own.map(({ id }) => ({
            actor_user_id: t.admin.id,
            household_id: expect.any(String),
            target_type: 'household_invitation',
            target_id: id,
            meta: { reason: 'accountDeactivated' },
          })),
        ),
      );

      await t.post(person.id, 'activate');
      expect(await open(promoting)).toEqual([]);
      const joiner = await t.newUser('joiner');
      const accepted = await request(t.server)
        .post('/api/invitations/accept')
        .set(withSession(await t.signIn(joiner)))
        .send({ token: own[0]!.token });
      expect(accepted.status).toBe(404);
      expect(accepted.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
    });

    const path = (householdId: string) => `/api/households/${householdId}/invitations`;
    const inFlight: [string, (id: string, renewed: string) => string][] = [
      ['made', (id) => path(id)],
      ['renewed', (id, renewed) => `${path(id)}/${renewed}/renew`],
    ];

    it.each(inFlight)('leave none behind that is %s at the same moment', async (_, to) => {
      const hid = await household([person, 'admin'], [other, 'admin']);
      const { id } = await invite(hid, other);
      const session: BrowserSession = await t.signIn(person);
      // The guard let the request in; the account is deactivated while it waits for the household.
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [
          () =>
            request(t.server).post(to(hid, id)).set(withSession(session)).send({ canEdit: true }),
        ],
        (runner) =>
          runner.query('UPDATE app_user SET deactivated_at = now() WHERE id = $1', [person.id]),
      );
      expect(response!.status).toBe(404);
      expect(
        await t.dataSource.query('SELECT 1 FROM household_invitation WHERE created_by = $1', [
          person.id,
        ]),
      ).toEqual([]);
    });
  });
});
